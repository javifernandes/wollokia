import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createInMemoryDataGraphStorage, field, graphSchema as schema } from '@ontahi/core/data-graph';
import { entity } from '@ontahi/core/entity';
import { createApplicationRuntimeProtocol, inProcessTasks, ontahi } from '@ontahi/core/runtime/server';
import { ontahiExpress } from '@ontahi/runtime-express';
import { createExpressRuntimeProtocolWebSocketServer } from '@ontahi/runtime-express/runtime-protocol';
import express from 'express';
import { Effect } from 'effect';
import { openCode } from './opencode.mjs';
import { localState } from './local-state.mjs';
import { accumulateTestResult, changesBetween, snapshotId, wollokWorkspace } from './workspace.mjs';

export function createWollokia({ agent, origin, workspace, storage, devtools = false }) {
  const saved = storage?.data ?? {};
  let session = saved.session;
  let mutating = false;
  let activeTurn = saved.activeTurn ? {
    ...saved.activeTurn, before: new Map(saved.activeTurn.before), recovered: true,
  } : undefined;
  let testRun = null;
  let testResult = saved.testResult;
  let interrupted = false;
  const diffs = new Map(saved.diffs);
  const persist = () => storage?.save({
    session,
    activeTurn: activeTurn && { started: activeTurn.started, previous: activeTurn.previous, before: [...activeTurn.before] },
    testResult,
    diffs: [...diffs],
  });
  const blank = { messages: [], error: '', question: null, busy: false };
  const exclusive = action => (...args) => Effect.promise(async () => {
    if (mutating) throw new Error('Ya hay una solicitud en curso.');
    mutating = true;
    try {
      return await action(...args);
    } finally {
      mutating = false;
    }
  });

  async function executeTests(testId) {
    testRun = { testId: testId ?? null };
    try {
      testResult = accumulateTestResult(testResult, await workspace.test(testId));
      await persist();
    } finally {
      testRun = null;
    }
  }

  async function inspect() {
    const observedTurn = activeTurn;
    const state = session ? await agent.snapshot(session) : blank;
    if (activeTurn && activeTurn === observedTurn && !state.busy && !state.question &&
        ((state.finished && state.turnId && state.turnId !== activeTurn.previous) || activeTurn.recovered)) {
      const turn = activeTurn;
      const after = await workspace.snapshot();
      if (activeTurn === turn) {
        let changes;
        if (state.turnId && state.turnId !== turn.previous) {
          changes = changesBetween(turn.before, after);
          diffs.set(state.turnId, changes);
        }
        interrupted = turn.recovered && (!state.finished || state.turnId === turn.previous);
        activeTurn = undefined;
        const persisted = persist();
        if (state.finished && !state.error && changes?.length) {
          void executeTests().catch(error => {
            testResult = { status: 'error', message: error.message, revision: snapshotId(after) };
          });
        }
        await persisted;
      }
    }
    if (activeTurn && activeTurn === observedTurn && state.turnId === activeTurn.previous && !state.busy &&
        Date.now() - activeTurn.started > 15_000) {
      activeTurn = undefined;
      interrupted = true;
      await persist();
    }
    const pending = state.question;
    const question = pending?.questions[0];
    const open = pending?.questions.length === 1 && question.options.length === 0 && question.custom !== false;
    const revision = testResult ? snapshotId(await workspace.snapshot()) : null;
    return {
      messages: state.messages,
      error: pending && !open ? 'OpenCode pidió una interacción que esta versión no admite.' :
        state.error || (interrupted ? 'El turno se interrumpió. Podés seguir con un nuevo mensaje.' : ''),
      busy: state.busy || Boolean(pending || activeTurn),
      run: activeTurn?.run ?? null,
      question: open ? {
        id: pending.id, text: question.question,
        ...(pending.tool?.callID ? { callId: pending.tool.callID } : {}),
      } : null,
      diffs: Object.fromEntries(diffs),
      testing: Boolean(testRun),
      testRun,
      testResult: testResult ? {
        ...testResult, stale: testResult.revision !== revision || Boolean(testResult.changedWhileRunning),
      } : null,
    };
  }

  async function startTurn({ text }, run) {
    if (text.length > 8000) throw new Error('El mensaje es demasiado largo.');
    if ((await inspect()).busy || testRun) throw new Error('Hay una ejecución en curso.');
    if (!session) {
      await agent.check();
      session = (await agent.create()).id;
    }
    const previous = (await agent.snapshot(session)).turnId;
    const turn = { previous, before: await workspace.snapshot(), started: Date.now(), run };
    activeTurn = turn;
    interrupted = false;
    await persist();
    return turn;
  }

  async function streamTurn(turn, text, context, signal) {
    const controller = new AbortController();
    const streamSignal = AbortSignal.any([controller.signal, signal]);
    const parts = new Map();
    let changed = false;
    let refresh = true;
    let sent = false;
    try {
      try {
        const connectTimeout = setTimeout(() => controller.abort(), 3000);
        try {
          const stream = await agent.subscribe(session, streamSignal, ({ type, properties }) => {
            if (type === 'message.part.updated') {
              const { part } = properties;
              if (part.type === 'text' && !part.synthetic && !part.ignored) {
                parts.set(part.id, { text: part.text, streamed: parts.get(part.id)?.streamed ?? false });
                changed = true;
              } else if (parts.delete(part.id)) changed = true;
            } else if (type === 'message.part.delta' && properties.field === 'text') {
              const part = parts.get(properties.partID);
              if (part) {
                part.text += properties.delta;
                part.streamed = true;
                changed = true;
              }
            } else if (type === 'message.part.removed') {
              if (parts.delete(properties.partID)) changed = true;
            } else if (type.startsWith('question.') || type.startsWith('session.')) {
              refresh = true;
            }
          });
          void stream.closed.catch(() => {});
        } finally {
          clearTimeout(connectTimeout);
        }
      } catch {
        // The session snapshot can still finish the run if its event stream is unavailable.
      }
      signal.throwIfAborted();
      await agent.send(session, text);
      sent = true;
      let state;
      let nextRefresh = 0;
      let lastProgress;
      while (activeTurn === turn && !signal.aborted) {
        if (refresh || Date.now() >= nextRefresh) {
          refresh = false;
          state = await inspect();
          nextRefresh = Date.now() + 500;
          changed = true;
        }
        if (changed && activeTurn === turn) {
          changed = false;
          const currentTurn = state.messages.at(-1)?.turnId;
          const messages = currentTurn && currentTurn !== turn.previous
            ? state.messages.filter(message => message.turnId === currentTurn) : [];
          const present = new Set(messages.map(message => message.id));
          const streamed = [...parts].filter(([id, part]) => part.streamed && !present.has(id));
          const progress = {
            phase: state.question ? 'question' : 'responding',
            messages: messages.map(message => parts.get(message.id)?.streamed && message.role === 'assistant'
              ? { ...message, text: parts.get(message.id).text } : message),
          };
          if (currentTurn !== turn.previous && currentTurn) {
            progress.messages.push(...streamed.map(([id, part]) =>
              ({ id, role: 'assistant', text: part.text, turnId: currentTurn })));
          }
          const serialized = JSON.stringify(progress);
          if (lastProgress !== serialized) {
            await Effect.runPromise(context.progress({
              phase: progress.phase,
              // The published Runtime Protocol only accepts phase, message and percent.
              message: JSON.stringify(progress.messages),
            }), { signal });
            lastProgress = serialized;
          }
        }
        if (activeTurn === turn) await delay(80, undefined, { signal });
      }
      const complete = await inspect();
      if (complete.error) throw new Error(complete.error);
      return true;
    } catch (error) {
      if (activeTurn === turn && !sent) {
        activeTurn = undefined;
        await persist();
      }
      throw error;
    } finally {
      controller.abort();
    }
  }

  const Conversation = entity({
    name: 'Conversation',
    fields: { id: field.id() },
    domainOperationDefaults: { authority: 'server', exposure: 'bridge' },
    operations: ({ operation }) => ({
      inspect: operation({
        output: schema.json(),
        run: () => Effect.promise(inspect),
      }),
      send: operation({
        input: schema.object({ text: schema.nonEmptyString() }),
        durable: {
          runtime: 'in-process',
          progress: schema.object({ phase: schema.string(), message: schema.string() }),
          finalOutput: schema.boolean(),
        },
        run: (input, context) => Effect.gen(function* () {
          const run = { taskId: context.taskId, runId: context.runId };
          const turn = yield* exclusive(startTurn)(input, run);
          return yield* Effect.promise(signal => streamTurn(turn, input.text, context, signal));
        }),
      }),
      answer: operation({
        input: schema.object({ questionId: schema.nonEmptyString(), text: schema.nonEmptyString() }),
        output: schema.boolean(),
        run: exclusive(async ({ questionId, text }) => {
          if (!session || text.length > 500) throw new Error('Respuesta inválida.');
          await agent.answer(session, questionId, text);
          return true;
        }),
      }),
      runTests: operation({
        output: schema.boolean(),
        run: exclusive(async () => {
          if ((await inspect()).busy || testRun) throw new Error('Ya hay una ejecución en curso.');
          await executeTests();
          return true;
        }),
      }),
      runTest: operation({
        input: schema.object({ testId: schema.nonEmptyString() }),
        output: schema.boolean(),
        run: exclusive(async ({ testId }) => {
          if ((await inspect()).busy || testRun) throw new Error('Ya hay una ejecución en curso.');
          await executeTests(testId);
          return true;
        }),
      }),
      listTests: operation({
        output: schema.json(),
        run: () => Effect.promise(() => workspace.listTests()),
      }),
      readCode: operation({
        output: schema.json(),
        run: () => Effect.promise(async () => [...await workspace.snapshot()].map(([file, text]) => ({ file, text }))),
      }),
      readExercise: operation({
        output: schema.nullable(schema.string()),
        run: () => Effect.promise(() => workspace.exercise()),
      }),
    }),
  });

  const application = ontahi({
    storage: createInMemoryDataGraphStorage(), entities: [Conversation], tasks: inProcessTasks(),
  });
  const receiver = createApplicationRuntimeProtocol({ application, policies: [] });
  const app = express();
  app.disable('x-powered-by');
  app.use((request, response, next) => {
    if (request.get('host') !== new URL(origin).host ||
        (request.method !== 'GET' && request.get('origin') !== origin)) {
      response.sendStatus(403);
      return;
    }
    next();
  });
  app.get('/wollokia-config', (_request, response) =>
    response.set('Cache-Control', 'no-store').json({ devtools }));
  app.use(ontahiExpress(application, {
    legacyRuntimeEndpoints: false,
    runtimeProtocol: { receiver, context: () => ({ principal: null }) },
  }));
  app.use(express.static(fileURLToPath(new URL('./dist', import.meta.url))));
  app.observeRuns = server => createExpressRuntimeProtocolWebSocketServer({
    server, receiver, context: () => ({ principal: null }),
    authorizeUpgrade: request => request.headers.origin === origin && request.headers.host === new URL(origin).host,
  });
  return app;
}

async function main() {
  if (!process.env.WOLLOKIA_REPO) throw new Error('Configurá WOLLOKIA_REPO con un clon descartable.');
  const directory = await realpath(process.env.WOLLOKIA_REPO);
  await stat(path.join(directory, '.git'));
  await stat(path.join(directory, 'solucion.wlk'));
  const port = Number(process.env.PORT ?? 4180);
  const origin = `http://127.0.0.1:${port}`;
  const password = process.env.OPENCODE_SERVER_PASSWORD;
  const agent = openCode({
    directory,
    origin: process.env.OPENCODE_URL ?? 'http://127.0.0.1:49172',
    authorization: password && `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`,
    model: { providerID: 'opencode', modelID: 'big-pickle' },
  });
  await agent.check();
  const storage = process.env.WOLLOKIA_STATE_DIR ? await localState(process.env.WOLLOKIA_STATE_DIR) : undefined;
  const app = createWollokia({
    agent, origin, workspace: wollokWorkspace(directory), storage,
    devtools: process.env.WOLLOKIA_DEVTOOLS === '1',
  });
  const server = app.listen(port, '127.0.0.1', () => console.log(origin));
  app.observeRuns(server);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

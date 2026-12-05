import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInMemoryDataGraphStorage, field, graphSchema as schema } from '@ontahi/core/data-graph';
import { entity } from '@ontahi/core/entity';
import { createApplicationRuntimeProtocol, ontahi } from '@ontahi/core/runtime/server';
import { ontahiExpress } from '@ontahi/runtime-express';
import express from 'express';
import { Effect } from 'effect';
import { openCode } from './opencode.mjs';
import { localState } from './local-state.mjs';
import { changesBetween, snapshotId, wollokWorkspace } from './workspace.mjs';

export function createWollokia({ agent, origin, workspace, storage, devtools = false }) {
  const saved = storage?.data ?? {};
  let session = saved.session;
  let mutating = false;
  let activeTurn = saved.activeTurn ? {
    ...saved.activeTurn, before: new Map(saved.activeTurn.before), recovered: true,
  } : undefined;
  let testing = false;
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
  const exclusive = action => input => Effect.promise(async () => {
    if (mutating) throw new Error('Ya hay una solicitud en curso.');
    mutating = true;
    try {
      return await action(input);
    } finally {
      mutating = false;
    }
  });

  async function inspect() {
    const observedTurn = activeTurn;
    const state = session ? await agent.snapshot(session) : blank;
    if (activeTurn && activeTurn === observedTurn && !state.busy && !state.question &&
        ((state.finished && state.turnId && state.turnId !== activeTurn.previous) || activeTurn.recovered)) {
      const turn = activeTurn;
      const after = await workspace.snapshot();
      if (activeTurn === turn) {
        if (state.turnId && state.turnId !== turn.previous) {
          diffs.set(state.turnId, changesBetween(turn.before, after));
        }
        interrupted = turn.recovered && (!state.finished || state.turnId === turn.previous);
        activeTurn = undefined;
        await persist();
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
      question: open ? {
        id: pending.id, text: question.question,
        ...(pending.tool?.callID ? { callId: pending.tool.callID } : {}),
      } : null,
      diffs: Object.fromEntries(diffs),
      testing,
      testResult: testResult ? {
        ...testResult, stale: testResult.revision !== revision || Boolean(testResult.changedWhileRunning),
      } : null,
    };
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
        output: schema.boolean(),
        run: exclusive(async ({ text }) => {
          if (text.length > 8000) throw new Error('El mensaje es demasiado largo.');
          if (testing || (await inspect()).busy) throw new Error('Hay una ejecución en curso.');
          if (!session) {
            await agent.check();
            session = (await agent.create()).id;
          }
          const previous = (await agent.snapshot(session)).turnId;
          activeTurn = { previous, before: await workspace.snapshot(), started: Date.now() };
          interrupted = false;
          try {
            await persist();
            await agent.send(session, text);
          } catch (error) {
            activeTurn = undefined;
            await persist();
            throw error;
          }
          return true;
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
          if ((await inspect()).busy) throw new Error('Esperá a que termine el turno.');
          testing = true;
          try {
            testResult = await workspace.test();
            await persist();
            return true;
          } finally {
            testing = false;
          }
        }),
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

  const application = ontahi({ storage: createInMemoryDataGraphStorage(), entities: [Conversation] });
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
  createWollokia({
    agent, origin, workspace: wollokWorkspace(directory), storage,
    devtools: process.env.WOLLOKIA_DEVTOOLS === '1',
  })
    .listen(port, '127.0.0.1', () => console.log(origin));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

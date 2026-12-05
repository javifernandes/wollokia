import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openCode } from './opencode.mjs';
import { createWollokia } from './server.mjs';
import { snapshotId } from './workspace.mjs';
import { localState } from './local-state.mjs';

test('recovers an open question and answers it exactly once in the original session', async t => {
  let pending = false;
  let prompts = 0;
  let replies = 0;
  let files = new Map([['solucion.wlk', '// cambio previo\n']]);
  const agent = openCode({
    origin: 'http://127.0.0.1:49172',
    directory: '/tmp/fake-wollokia',
    model: { providerID: 'opencode', modelID: 'big-pickle' },
    async request(url, options) {
      const json = value => Response.json(value);
      assert.equal(url.searchParams.get('directory'), '/tmp/fake-wollokia');
      switch (url.pathname) {
        case '/agent': return json([{ name: 'estudiante', permission: [
          { permission: 'question', pattern: '*', action: 'allow' },
        ] }]);
        case '/session': return json({ id: 'ses_fixture' });
        case '/session/ses_fixture/prompt_async':
          assert.equal(JSON.parse(options.body).agent, 'estudiante');
          prompts++;
          pending = true;
          return new Response(null, { status: 204 });
        case '/session/ses_fixture/message': return json(prompts ? [
          { info: { id: 'msg_user', role: 'user' }, parts: [] },
          ...(replies ? [{ info: {
            id: 'msg_assistant', role: 'assistant', parentID: 'msg_user',
            finish: 'stop', time: { completed: 1 },
          }, parts: [] }] : []),
        ] : []);
        case '/session/status': return json(pending ? { ses_fixture: { type: 'busy' } } : {});
        case '/question': return json(pending ? [{
          id: 'que_fixture', sessionID: 'ses_fixture',
          questions: [{ question: '¿Cómo querés llamar a la clase?', options: [] }],
        }] : []);
        case '/question/que_fixture/reply':
          assert.deepEqual(JSON.parse(options.body), { answers: [['PedidoSpike']] });
          replies++;
          pending = false;
          files = new Map([['solucion.wlk', '// cambio previo\nclass PedidoSpike { }\n']]);
          return json(true);
        default: throw new Error(`Unexpected OpenCode request: ${url.pathname}`);
      }
    },
  });
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const workspace = {
    snapshot: async () => files,
    test: async () => ({ status: 'passed', code: 0, output: 'OK', revision: snapshotId(files) }),
  };
  const directory = await mkdtemp(path.join(tmpdir(), 'wollokia-persistence-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const mount = async () => {
    server.removeAllListeners('request');
    server.on('request', createWollokia({ agent, origin, workspace, storage: await localState(directory) }));
  };
  await mount();
  async function invoke(name, input = {}) {
    const response = await fetch(`${origin}/runtime`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({
        protocol: 'ontahi.runtime', version: 1, kind: 'request', id: crypto.randomUUID(), family: 'operation',
        body: { version: 1, kind: 'invoke', operationId: `Conversation.${name}`, input },
      }),
    });
    const envelope = await response.json();
    assert.ok(envelope.body?.result, JSON.stringify(envelope));
    return envelope.body.result;
  }
  const empty = await invoke('inspect');
  assert.equal(empty.ok, true, JSON.stringify(empty));
  assert.equal((await invoke('send', { text: 'Agregá una clase vacía.' })).ok, true);
  const first = (await invoke('inspect')).value;
  assert.deepEqual(first.question, { id: 'que_fixture', text: '¿Cómo querés llamar a la clase?' });
  await mount();
  assert.deepEqual((await invoke('inspect')).value.question, first.question);
  const answer = { questionId: first.question.id, text: 'PedidoSpike' };
  assert.equal((await invoke('answer', answer)).ok, true);
  assert.equal((await invoke('answer', answer)).ok, false);
  const complete = (await invoke('inspect')).value;
  assert.equal(complete.question, null);
  assert.equal(complete.busy, false);
  assert.equal(complete.diffs.msg_user.length, 1);
  assert.match(complete.diffs.msg_user[0].patch, /^\+class PedidoSpike/m);
  assert.doesNotMatch(complete.diffs.msg_user[0].patch, /^\+\/\/ cambio previo/m);
  assert.equal((await invoke('runTests')).ok, true);
  assert.equal((await invoke('inspect')).value.testResult.stale, false);
  await mount();
  assert.equal((await invoke('inspect')).value.testResult.output, 'OK');
  assert.deepEqual((await invoke('inspect')).value.diffs, complete.diffs);
  files = new Map([['solucion.wlk', '// cambio posterior\n']]);
  assert.equal((await invoke('inspect')).value.testResult.stale, true);
  assert.deepEqual((await invoke('inspect')).value.diffs, complete.diffs);
  assert.equal(prompts, 1);
  assert.equal(replies, 1);
});

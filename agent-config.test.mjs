import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { appAgentEnvironment, appAgentHeading } from './agent-config.mjs';

test('launches OpenCode with an app-owned A3 agent and registrar', async t => {
  const state = await mkdtemp(path.join(tmpdir(), 'wollokia-agent-config-'));
  t.after(() => rm(state, { recursive: true, force: true }));
  const env = await appAgentEnvironment(state, {
    OPENCODE_CONFIG: '/fixture/opencode.json',
    OPENCODE_CONFIG_DIR: '/fixture/.opencode',
    OPENCODE_DB: '/fixture/history.sqlite',
  });
  assert.equal(env.OPENCODE_DISABLE_PROJECT_CONFIG, '1');
  assert.equal(env.OPENCODE_CONFIG, undefined);
  assert.equal(env.OPENCODE_CONFIG_DIR, undefined);
  assert.equal(env.OPENCODE_DB, '/fixture/history.sqlite');
  const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT);
  assert.equal(config.default_agent, 'estudiante');
  assert.equal(config.agent.estudiante.permission.question, 'allow');
  const { prompt } = config.agent.estudiante;
  assert.ok(prompt.startsWith(appAgentHeading));
  assert.match(prompt, /Nivel de ayuda fijo/);
  assert.match(prompt, /sh '[^']+\/agent\/scripts\/registrar-interaccion\.sh' --input/);
  assert.doesNotMatch(prompt, /sh scripts\/registrar-interaccion\.sh/);
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { changesBetween, wollokWorkspace } from './workspace.mjs';

test('keeps the turn diff after committing and runs real Wollok tests', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'wollokia-workspace-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
  const put = (file, text) => writeFile(path.join(root, file), text);
  await put('package.json', '{"name":"wollokia-fixture","version":"1.0.0"}');
  await put('solucion.wlk', 'class Original {}\n');
  git('init');
  git('add', '.');
  git('-c', 'user.name=WollokIA', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'fixture');

  await put('solucion.wlk', 'class Original {}\n// Cambio previo\n');
  const workspace = wollokWorkspace(root);
  const before = await workspace.snapshot();
  await put('solucion.wlk', 'class Original {}\n// Cambio previo\nclass DelTurno {}\n');
  await put('solucion.wtest', 'test "suma" { assert.equals(2, 1 + 1) }\n');
  git('add', '.');
  git('-c', 'user.name=WollokIA', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'turno');

  const changes = changesBetween(before, await workspace.snapshot());
  assert.equal(changes.length, 2);
  assert.match(changes[0].patch, /^\+class DelTurno/m);
  assert.doesNotMatch(changes[0].patch, /^\+\/\/ Cambio previo/m);
  assert.match(changes[1].patch, /^--- \/dev\/null/m);
  const passed = await workspace.test();
  assert.equal(passed.status, 'passed', passed.output);
  assert.match(passed.output, /1 passed/);

  await put('solucion.wtest', 'test "suma" { assert.equals(3, 1 + 1) }\n');
  const failed = await workspace.test();
  assert.equal(failed.status, 'failed', failed.output);
  assert.equal(failed.code, 2);
  assert.match(failed.output, /1 failed/);

  await put('solucion.wtest', '');
  const empty = await workspace.test();
  assert.equal(empty.status, 'empty', empty.output);
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { accumulateTestResult, changesBetween, wollokWorkspace } from './workspace.mjs';
import { testDiagnostic } from './wollok-diagnostics.mjs';

test('presents a saved Wollok diagnostic as a test name, readable cause and source location', () => {
  const diagnostic = testDiagnostic('testSolucion."Puede entregar"', JSON.stringify([
    'wollok.lang.EvaluationError: Error: Materiales is an abstract class, you cannot generate instances',
    '  at testSolucion."Puede entregar" [testSolucion.wtest:4]',
  ]));
  assert.deepEqual(diagnostic, {
    name: 'Puede entregar',
    message: 'No se puede crear una instancia de Materiales porque es una clase abstracta.',
    location: 'testSolucion.wtest:4',
    trace: [],
  });
  assert.equal(testDiagnostic('suma', 'AssertionError: Valores distintos').message, 'Valores distintos');
});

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
  assert.equal(await workspace.exercise(), null);
  await put('enunciado.md', '# Corralón\n');
  assert.equal(await workspace.exercise(), '# Corralón\n');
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
  assert.equal(passed.status, 'passed', passed.message);
  assert.deepEqual(passed.counts, { passed: 1, failed: 0, errored: 0 });
  assert.equal(passed.cases[0].status, 'passed');

  await put('solucion.wtest', 'describe "entregas" {\n test "suma" { assert.equals(2, 1 + 1) }\n test "otro" { assert.that(false) }\n }\nobject fixture {}\n');
  const tests = await workspace.listTests();
  assert.deepEqual(tests.map(({ group, name, line }) => [group, name, line]),
    [['entregas', 'suma', 2], ['entregas', 'otro', 3]]);
  const individual = await workspace.test(tests[0].id);
  assert.equal(individual.status, 'passed', individual.message);
  assert.deepEqual(individual.cases.map(({ status }) => status), ['passed', 'idle']);
  const other = await workspace.test(tests[1].id);
  const combined = accumulateTestResult(individual, other);
  assert.deepEqual(combined.cases.map(({ status }) => status), ['passed', 'failed']);
  assert.deepEqual(combined.counts, { passed: 1, failed: 1, errored: 0 });
  assert.deepEqual(accumulateTestResult(combined, individual).counts, combined.counts);

  await put('solucion.wtest', 'test "suma" { assert.equals(3, 1 + 1) }\n');
  const failed = await workspace.test();
  assert.equal(failed.status, 'failed', failed.message);
  assert.equal(failed.code, 2);
  assert.deepEqual(failed.counts, { passed: 0, failed: 1, errored: 0 });
  assert.match(failed.failures[0].name, /suma/);
  assert.equal(testDiagnostic(failed.failures[0].name, failed.failures[0].detail).name, 'suma');

  await put('solucion.wtest', '');
  const empty = await workspace.test();
  assert.equal(empty.status, 'empty', empty.message);
  assert.deepEqual(empty.counts, { passed: 0, failed: 0, errored: 0 });
});

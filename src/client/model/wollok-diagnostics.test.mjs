import assert from 'node:assert/strict';
import test from 'node:test';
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

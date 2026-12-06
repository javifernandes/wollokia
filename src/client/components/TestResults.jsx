import React from 'react';
import { Circle, CircleAlert, CircleCheck, CircleMinus, CircleX, FastForward, LoaderCircle, Play } from 'lucide-react';
import { testDiagnostic } from '../model/wollok-diagnostics.mjs';

export const testLabels = {
  passed: 'Tests exitosos', failed: 'Fallaron los tests', empty: 'No se encontraron tests',
  error: 'No se pudieron ejecutar los tests',
};

export function TestResults({ result, testRun, cases, onRun, onSource, disabled }) {
  const outcomes = new Map(result?.stale ? [] : result?.cases?.map(test => [test.id, test.status]));
  const failures = new Map(result?.failures?.map(test => [test.name, test.detail]));
  const unmatchedFailures = result?.failures?.filter(failure => !cases.some(test => test.id === failure.name));
  return (
    <section className="test-result" aria-label="Resultado de los tests" aria-live="polite">
      <div className="test-heading">
        <h2>Tests</h2>
        <TestRunButton icon={FastForward} label="Correr todos los tests"
          runningLabel="Corriendo todos los tests" running={testRun?.testId === null}
          disabled={disabled} onClick={() => onRun()} />
      </div>
      {!result ? <p className="muted">Todavía no corriste los tests.</p> : <>
        <p className={`test-status ${result.status}`}>
          {testLabels[result.status]}
        </p>
        {result.counts && (
          <dl className="test-counts">
            {[
              [CircleCheck, 'passed', 'Pasaron'],
              [CircleX, 'failed', 'Fallaron'],
              [CircleAlert, 'errored', 'Con error'],
            ].map(([Icon, key, label]) => (
              <div key={key} className={result.counts[key] ? key : undefined}>
                <Icon size={15} aria-hidden="true" />
                <dd>{result.counts[key]}</dd><dt>{label}</dt>
              </div>
            ))}
          </dl>
        )}
        {result.stale && <p className="muted">El código cambió desde la última corrida.</p>}
        {result.message && <p className="test-error">{result.message}</p>}
        {unmatchedFailures?.length > 0 && (
          <ul className="test-failures">
            {unmatchedFailures.map(({ name, detail }, index) => {
              const diagnostic = testDiagnostic(name, detail);
              return (
                <li key={`${name}-${index}`}>
                  <CircleX className="test-case-icon" size={17} aria-label="Test fallido" />
                  <div>
                    <h3>{diagnostic.name}</h3>
                    <p>{diagnostic.message}</p>
                    {diagnostic.location && <code className="test-location">{diagnostic.location}</code>}
                    {diagnostic.trace.length > 0 && (
                      <details className="test-trace"><summary>Ver traza</summary><pre>{diagnostic.trace.join('\n')}</pre></details>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </>}
      {cases.length > 0 && <ul className="test-failures test-catalog">
        {cases.map(test => {
          const status = outcomes.get(test.id) ?? (!result?.stale && failures.has(test.id) ? 'failed' : 'idle');
          const [Icon, label] = ({
            passed: [CircleCheck, 'Pasó'], failed: [CircleX, 'Falló'],
            skipped: [CircleMinus, 'Omitido'], idle: [Circle, 'Sin resultado'],
          })[status];
          const diagnostic = failures.has(test.id) && testDiagnostic(test.id, failures.get(test.id));
          return <li key={test.id} className={status}>
            <Icon size={16} className="test-case-icon" aria-label={label} />
            <div>
              <h3>{test.name}</h3>
              <p><button className="test-source" onClick={() => onSource(test)}>
                {test.file}{test.line && `:${test.line}`}
              </button>{test.group && ` · ${test.group}`}</p>
              {diagnostic && <p>{diagnostic.message}{diagnostic.location && <> · <code>{diagnostic.location}</code></>}</p>}
            </div>
            {test.runnable && <TestRunButton icon={Play} label={`Correr ${test.name}`}
              runningLabel={`Corriendo ${test.name}`} running={testRun?.testId === test.id}
              disabled={disabled} onClick={() => onRun(test.id)} />}
          </li>;
        })}
      </ul>}
    </section>
  );
}

function TestRunButton({ icon: Icon, label, runningLabel, running, disabled, onClick }) {
  const name = running ? runningLabel : label;
  return <button className="secondary icon-control test-run-button" aria-label={name} title={name}
    aria-busy={running || undefined} disabled={disabled} onClick={onClick}>
    {running ? <LoaderCircle className="test-run-spinner" size={16} aria-hidden="true" /> : <Icon size={16} aria-hidden="true" />}
  </button>;
}

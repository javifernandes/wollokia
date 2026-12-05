import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Markdown from 'react-markdown';
import { CircleAlert, CircleCheck, CircleX } from 'lucide-react';
import { Diff, Hunk, parseDiff } from 'react-diff-view';
import 'react-diff-view/style/index.css';
import { CodeView } from './code-view.jsx';
import { Composer } from './composer.jsx';
import { testDiagnostic } from './wollok-diagnostics.mjs';
import './style.css';

function MarkdownBlock({ children }) {
  const code = React.isValidElement(children) && children.type === 'code' ? children.props : null;
  const language = code?.className?.match(/\blanguage-([\w-]+)/)?.[1]?.toLowerCase();
  if (typeof code?.children !== 'string' || (language && !['wollok', 'wlk', 'wtest', 'wpgm'].includes(language))) {
    return <pre>{children}</pre>;
  }
  return <CodeView file="Bloque de código Wollok" text={code.children.replace(/\n$/, '')} lineNumbers={false} />;
}

const markdownComponents = { pre: MarkdownBlock };

const TurnDiff = React.memo(function TurnDiff({ file, patch }) {
  const parsed = parseDiff(`diff --git a/${file} b/${file}\n${patch}`)[0];
  const changes = parsed?.hunks.flatMap(hunk => hunk.changes) ?? [];
  const added = changes.filter(line => line.type === 'insert').length;
  const removed = changes.filter(line => line.type === 'delete').length;
  return (
    <details className="diff-file">
      <summary>
        <span className="file-chevron" aria-hidden="true">›</span>
        <span className="diff-path">{file}</span>
        <span className="diff-stats" aria-label={`${added} añadidas, ${removed} eliminadas`}>
          <span className="insertions">+{added}</span><span className="deletions">−{removed}</span>
        </span>
      </summary>
      {parsed?.hunks.length ? (
        <div className="patch-table">
          <Diff viewType="unified" diffType={parsed.type} hunks={parsed.hunks}>
            {hunks => hunks.map(hunk => <Hunk key={hunk.content} hunk={hunk} />)}
          </Diff>
        </div>
      ) : <pre aria-label={`Diff de ${file}`}>{patch}</pre>}
    </details>
  );
});

const testLabels = {
  passed: 'Tests exitosos', failed: 'Fallaron los tests', empty: 'No se encontraron tests',
  error: 'No se pudieron ejecutar los tests',
};

function TestResults({ result, testing }) {
  return (
    <section className="test-result" aria-label="Resultado de los tests" aria-live="polite">
      <h2>Tests</h2>
      {testing ? <p className="activity"><span aria-hidden="true" /> Ejecutando Wollok CLI…</p> :
        !result ? <p className="muted">Todavía no corriste los tests.</p> : <>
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
        {result.failures?.length > 0 && (
          <ul className="test-failures">
            {result.failures.map(({ name, detail }, index) => {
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
    </section>
  );
}

async function requestRuntime(envelope) {
  const response = await fetch('/runtime', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(envelope),
  });
  if (!response.ok) throw new Error('No se pudo completar la solicitud.');
  return response.json();
}

function createInvoker(request) {
  return async (operation, input) => {
    const envelope = await request({
      protocol: 'ontahi.runtime', version: 1, kind: 'request', id: crypto.randomUUID(), family: 'operation',
      body: { version: 1, kind: 'invoke', operationId: `Conversation.${operation}`, input },
    });
    const result = envelope.body?.result;
    if (!result?.ok) throw new Error('No se pudo completar la solicitud.');
    return result.value;
  };
}

function App({ invoke }) {
  const [state, setState] = useState(null);
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState('');
  const [recentAnswers, setRecentAnswers] = useState([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [runningTests, setRunningTests] = useState(false);
  const [showCode, setShowCode] = useState(true);
  const [pane, setPane] = useState('code');
  const [files, setFiles] = useState([]);
  const [selected, setSelected] = useState('');
  const [codeError, setCodeError] = useState(false);
  const [exercise, setExercise] = useState(undefined);
  const [exerciseError, setExerciseError] = useState(false);
  const generation = useRef(0);
  const history = useRef(null);
  const followLatest = useRef(true);

  useEffect(() => {
    let active = true;
    let timer;
    async function refresh() {
      const observed = generation.current;
      try {
        const snapshot = await invoke('inspect', {});
        if (active && observed === generation.current) {
          setState(snapshot);
          setOffline(false);
        }
      } catch {
        if (active && observed === generation.current) setOffline(true);
      } finally {
        if (showCode && pane === 'code' && active) {
          try {
            const nextFiles = await invoke('readCode', {});
            if (active) {
              setFiles(nextFiles);
              setCodeError(false);
            }
          } catch {
            if (active) setCodeError(true);
          }
        }
        if (active) timer = setTimeout(refresh, 1000);
      }
    }
    refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [invoke, showCode, pane]);

  useEffect(() => {
    if (!showCode || pane !== 'exercise') return;
    let active = true;
    setExerciseError(false);
    invoke('readExercise', {}).then(content => {
      if (active) setExercise(content);
    }).catch(() => {
      if (active) setExerciseError(true);
    });
    return () => { active = false; };
  }, [invoke, showCode, pane]);

  async function submit(event, operation, input, clear) {
    event.preventDefault();
    if (working || !input.text.trim()) return;
    generation.current++;
    setWorking(true);
    setError('');
    const text = input.text.trim();
    const question = operation === 'answer' ? state?.question : undefined;
    const precedingMessage = state?.messages.at(-1);
    try {
      await invoke(operation, { ...input, text });
      if (question && precedingMessage) {
        setRecentAnswers(current => [...current, { question, answer: text, after: precedingMessage.id }]);
      }
      setState(current => ({ ...current, busy: true, question: null }));
      clear('');
    } catch (failure) {
      setError(failure.message);
    } finally {
      generation.current++;
      setWorking(false);
    }
  }

  async function runTests() {
    setError('');
    setRunningTests(true);
    try {
      await invoke('runTests', {});
      const snapshot = await invoke('inspect', {});
      generation.current++;
      setState(snapshot);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setRunningTests(false);
    }
  }

  const recorded = state?.messages ?? [];
  const recordedCalls = new Set(recorded.map(message => message.callId).filter(Boolean));
  const pendingQuestion = state?.question && !recordedCalls.has(state.question.callId) &&
    !recentAnswers.some(({ question }) => question.id === state.question.id) ? state.question : null;
  const messages = recorded.flatMap(message => [
    message,
    ...recentAnswers.flatMap(({ question, answer, after }) => {
      if (after !== message.id || recordedCalls.has(question.callId)) return [];
      return [
        { id: `${question.id}:question`, role: 'assistant', turnId: message.turnId, text: question.text },
        { id: `${question.id}:answer`, role: 'user', turnId: message.turnId, text: answer },
      ];
    }),
  ]);
  const testing = runningTests || state?.testing;
  const result = state?.testResult;
  const status = testing ? 'running' : result?.stale ? 'stale' : result?.status ?? 'idle';
  const statusLabel = ({
    running: 'Corriendo tests…', stale: 'Resultado desactualizado', idle: 'Tests sin correr',
  })[status] ?? testLabels[status];
  const current = files.find(file => file.file === selected) ?? files[0];
  useLayoutEffect(() => {
    if (followLatest.current && history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [messages.length, messages.at(-1)?.text, state?.question?.id, state?.busy, Object.keys(state?.diffs ?? {}).length]);

  return (
    <main className={showCode ? 'with-code' : undefined}>
      <header className="masthead">
        <div className="identity">
          <img className="brand" src="/wollok.png" alt="" width="40" height="40" />
          <div><h1>Wollok.ia</h1><p className="muted">Práctica de diseño con Wollok</p></div>
        </div>
        <div className="actions">
          <button className="secondary" aria-expanded={showCode} aria-controls="code-pane"
            onClick={() => setShowCode(value => !value)}>{showCode ? 'Ocultar panel ›' : '‹ Mostrar panel'}</button>
        </div>
      </header>
      <div className="workspace-layout">
      <div className="conversation-pane">
      <div className="chat-history" ref={history} onScroll={event => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        followLatest.current = scrollHeight - scrollTop - clientHeight < 80;
      }}>
      {offline && <p role="alert">No se pudo conectar con el backend local. Reintentando…</p>}
      <section aria-label="Conversación">
        {messages.map((message, index) => {
          const changes = messages[index + 1]?.turnId !== message.turnId && state.diffs?.[message.turnId];
          return (
            <React.Fragment key={message.id}>
              <article className={message.role === 'user' ? 'student' : 'assistant'}>
                {message.role === 'user' ? <p>{message.text}</p> :
                  <Markdown skipHtml disallowedElements={['img']} components={markdownComponents}>{message.text}</Markdown>}
              </article>
              {changes && changes.length > 0 && (
                <section className="turn-changes" aria-label="Cambios del turno">
                  <div className="changes-label">Cambios del turno · {changes.length} {changes.length === 1 ? 'archivo' : 'archivos'}</div>
                  {changes.map(change => <TurnDiff key={change.file} {...change} />)}
                </section>
              )}
            </React.Fragment>
          );
        })}
        {pendingQuestion && (
          <article className="assistant pending-question" id="pending-question" role="status">
            <Markdown skipHtml disallowedElements={['img']} components={markdownComponents}>{pendingQuestion.text}</Markdown>
          </article>
        )}
      </section>
      {state?.busy && !pendingQuestion && !state.error &&
        <p role="status" className="activity"><span aria-hidden="true" />
          El asistente está trabajando…
        </p>}
      {(error || state?.error) && <p role="alert">{error || state.error}</p>}
      </div>
      <Composer key={pendingQuestion?.id ?? 'message'} replying={Boolean(pendingQuestion)}
        value={pendingQuestion ? answer : text} onChange={pendingQuestion ? setAnswer : setText}
        disabled={working || offline || (!pendingQuestion && (!state || state.busy || testing))}
        onSubmit={event => pendingQuestion
          ? submit(event, 'answer', { questionId: pendingQuestion.id, text: answer }, setAnswer)
          : submit(event, 'send', { text }, setText)} />
      </div>
      {showCode && (
        <div className="exercise-workbench">
        <aside className="code-pane" id="code-pane" aria-label="Panel del ejercicio">
          <nav className="pane-tabs" aria-label="Vistas del ejercicio">
            {[['exercise', 'Enunciado'], ['code', 'Código'], ['tests', 'Tests']].map(([id, label]) => (
              <button key={id} aria-pressed={pane === id} onClick={() => setPane(id)}>{label}</button>
            ))}
          </nav>
          {pane === 'exercise' && <section className="exercise">
            {exerciseError ? <p role="alert">No se pudo leer el enunciado.</p> :
              exercise === undefined ? <p className="muted">Cargando enunciado…</p> :
                !exercise?.trim() ? <p className="muted">Este repo no tiene un enunciado.</p> :
                  <Markdown skipHtml disallowedElements={['img']} components={markdownComponents}>{exercise}</Markdown>}
          </section>}
          {pane === 'code' && codeError && <p role="alert">No se pudo leer el código actual.</p>}
          {pane === 'code' && current && <>
            <nav className="files" aria-label="Archivos del ejercicio">
              {files.map(({ file }) => <button key={file} aria-pressed={file === current.file}
                onClick={() => setSelected(file)}>{file}</button>)}
            </nav>
            <CodeView file={current.file} text={current.text} />
          </>}
          {pane === 'tests' && <TestResults result={result} testing={testing} />}
        </aside>
      <footer className="workbench-status">
        <button className="test-indicator" onClick={() => setPane('tests')}>
          <span aria-hidden="true" className={`status-light ${status}`} />
          <span role="status">{statusLabel}</span>
        </button>
        <button className="run-tests" onClick={runTests} disabled={working || offline || !state || state.busy || testing}>
          Correr tests
        </button>
      </footer>
        </div>
      )}
      </div>
    </main>
  );
}

async function start() {
  const config = await fetch('/wollokia-config')
    .then(response => response.ok ? response.json() : null).catch(() => null);
  const devtools = config?.devtools === true
    ? await import('./devtools.jsx').then(module => module.createDevtools(requestRuntime)).catch(error => {
      console.error('No se pudo cargar Ontahí Devtools.', error);
      return null;
    }) : null;
  const invoke = createInvoker(devtools?.request ?? requestRuntime);
  createRoot(document.getElementById('root')).render(<><App invoke={invoke} />{devtools?.panel}</>);
}

void start();

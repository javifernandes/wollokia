import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createWebSocketRuntimeTransport } from '@ontahi/react/graph';
import { createRoot } from 'react-dom/client';
import Markdown from 'react-markdown';
import { Circle, CircleAlert, CircleCheck, CircleMinus, CircleX, FastForward, LoaderCircle, PanelRightClose, PanelRightOpen, Play } from 'lucide-react';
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
const workingPhrases = ['Wollokeando', 'Lombardizando', 'Mandando mensajes', 'Buscando el polimorfismo', 'Hablando con Pepita'];

function AssistantReply({ text, canCollapse }) {
  const recap = canCollapse && text.match(
    /^(?:#{1,6}\s+)?(?:\*\*)?preguntas y respuestas[^\n]{0,100}:\s*(?:\*\*)?\s*\n((?:\s*[-*+]\s+[^\n]+(?:\n[ \t]+[^\n]+)*\n*)+)/i
  );
  const inline = canCollapse && !recap && text.match(
    /^\s*pregunta(?: \([^\n)]*\))?:\s*[^\n]+?\s+respuesta(?: del estudiante)?:\s*[^\n]+?(?:[.!?](?=\s+[A-ZÁÉÍÓÚÑ])|(?=\n|$))/i
  );
  const collapsed = recap || inline;
  const markdown = content => <Markdown skipHtml disallowedElements={['img']} components={markdownComponents}>{content}</Markdown>;
  return collapsed ? <>
    <details className="question-recap">
      <summary>Preguntas y respuestas del turno</summary>
      {markdown((recap?.[1] ?? inline[0]).trim())}
    </details>
    {markdown(text.slice(collapsed[0].length).trimStart())}
  </> : markdown(text);
}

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

function TestResults({ result, testRun, cases, onRun, onSource, disabled }) {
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

function App({ invoke, observe }) {
  const [state, setState] = useState(null);
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState('');
  const [recentAnswers, setRecentAnswers] = useState([]);
  const [working, setWorking] = useState(false);
  const [startingRun, setStartingRun] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [localTestRun, setLocalTestRun] = useState(null);
  const [testCases, setTestCases] = useState([]);
  const [workingPhrase, setWorkingPhrase] = useState(workingPhrases[0]);
  const [showCode, setShowCode] = useState(true);
  const [pane, setPane] = useState('code');
  const [files, setFiles] = useState([]);
  const [selected, setSelected] = useState('');
  const [sourceTarget, setSourceTarget] = useState(null);
  const [codeError, setCodeError] = useState(false);
  const [exercise, setExercise] = useState(undefined);
  const [exerciseError, setExerciseError] = useState(false);
  const generation = useRef(0);
  const history = useRef(null);
  const followLatest = useRef(true);
  const runId = startingRun?.runId ?? state?.run?.runId;
  const taskId = startingRun?.taskId ?? state?.run?.taskId;

  useEffect(() => {
    if (!runId || !taskId) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function follow() {
      try {
        for await (const snapshot of observe({ runId, taskId }, { signal })) {
          if (signal.aborted) return;
          if (snapshot.progress?.message && !['completed', 'failed', 'cancelled'].includes(snapshot.status)) {
            setProgress({ runId, messages: JSON.parse(snapshot.progress.message) });
          }
          if (['completed', 'failed', 'cancelled'].includes(snapshot.status)) {
            if (snapshot.status === 'failed') setError('OpenCode no pudo completar el turno.');
            const next = await invoke('inspect', {});
            if (!signal.aborted) {
              generation.current++;
              setState(next);
              setProgress(null);
              setStartingRun(null);
            }
          }
        }
      } catch {
        if (!signal.aborted) {
          setProgress(null);
          setStartingRun(null);
        }
      }
    }
    follow();
    return () => controller.abort();
  }, [invoke, observe, runId, taskId]);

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

  const busy = Boolean(state?.busy || startingRun);
  useEffect(() => {
    if (!busy) return;
    let index = Math.floor(Math.random() * workingPhrases.length);
    setWorkingPhrase(workingPhrases[index]);
    const timer = setInterval(() => {
      index = (index + 1 + Math.floor(Math.random() * (workingPhrases.length - 1))) % workingPhrases.length;
      setWorkingPhrase(workingPhrases[index]);
    }, 6500);
    return () => clearInterval(timer);
  }, [busy]);

  const turnCount = Object.keys(state?.diffs ?? {}).length;
  useEffect(() => {
    if (!showCode || pane !== 'tests') return;
    let active = true;
    invoke('listTests', {}).then(cases => {
      if (active) setTestCases(cases);
    }).catch(() => {
      if (active) setTestCases([]);
    });
    return () => { active = false; };
  }, [invoke, pane, showCode, turnCount, state?.testResult?.revision]);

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
      const result = await invoke(operation, { ...input, text });
      if (operation === 'send') setStartingRun(result);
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

  async function runTests(testId) {
    setError('');
    setLocalTestRun({ testId: testId ?? null });
    try {
      await invoke(testId ? 'runTest' : 'runTests', testId ? { testId } : {});
      const snapshot = await invoke('inspect', {});
      generation.current++;
      setState(snapshot);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setLocalTestRun(null);
    }
  }

  const savedMessages = state?.messages ?? [];
  const liveMessages = progress && progress.runId === runId ? progress.messages : [];
  const liveTurn = liveMessages[0]?.turnId;
  const recorded = liveTurn
    ? [...savedMessages.filter(message => message.turnId !== liveTurn), ...liveMessages]
    : savedMessages;
  const recordedCalls = new Set(recorded.map(message => message.callId).filter(Boolean));
  const turnsWithQuestions = new Set(recorded.filter(message => message.callId).map(message => message.turnId));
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
  const testRun = localTestRun ?? state?.testRun ?? (state?.testing ? { testId: null } : null);
  const testing = Boolean(testRun);
  const testsDisabled = working || offline || !state || busy || testing;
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
          <button className="secondary icon-control" aria-expanded={showCode} aria-controls="code-pane"
            aria-label={showCode ? 'Ocultar panel' : 'Mostrar panel'} title={showCode ? 'Ocultar panel' : 'Mostrar panel'}
            onClick={() => setShowCode(value => !value)}>
            {showCode ? <PanelRightClose size={19} aria-hidden="true" /> : <PanelRightOpen size={19} aria-hidden="true" />}
          </button>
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
                  <AssistantReply text={message.text} canCollapse={turnsWithQuestions.has(message.turnId) && !message.callId} />}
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
      {busy && !pendingQuestion && !state?.error &&
        <p role="status" className="activity"><span aria-hidden="true" />
          {workingPhrase}…
        </p>}
      {(error || state?.error) && <p role="alert">{error || state.error}</p>}
      </div>
      <Composer key={pendingQuestion?.id ?? 'message'} replying={Boolean(pendingQuestion)}
        value={pendingQuestion ? answer : text} onChange={pendingQuestion ? setAnswer : setText}
        disabled={working || offline || (!pendingQuestion && (!state || state.busy || startingRun || testing))}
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
                onClick={() => { setSourceTarget(null); setSelected(file); }}>{file}</button>)}
            </nav>
            <CodeView file={current.file} text={current.text} target={sourceTarget} />
          </>}
          {pane === 'tests' && <TestResults result={result} testRun={testRun}
            cases={testCases} onRun={runTests} disabled={testsDisabled} onSource={({ file, line }) => {
              setSelected(file);
              setSourceTarget({ file, line });
              setPane('code');
            }} />}
        </aside>
      <footer className="workbench-status">
        <button className="test-indicator" onClick={() => setPane('tests')}>
          <span aria-hidden="true" className={`status-light ${status}`} />
          <span role="status">{statusLabel}</span>
        </button>
        <button className="run-tests icon-control" onClick={() => runTests()} disabled={testsDisabled}
          aria-label="Correr tests" title="Correr tests">
          <Play size={16} aria-hidden="true" />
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
  const socket = createWebSocketRuntimeTransport({ url: '/runtime' });
  const devtools = config?.devtools === true
    ? await import('./devtools.jsx').then(module => module.createDevtools(requestRuntime, socket)).catch(error => {
      console.error('No se pudo cargar Ontahí Devtools.', error);
      return null;
    }) : null;
  const invoke = createInvoker(devtools?.request ?? requestRuntime);
  const observe = devtools?.observe ?? socket.durableOperation.observe;
  createRoot(document.getElementById('root')).render(<><App invoke={invoke} observe={observe} />{devtools?.panel}</>);
}

void start();

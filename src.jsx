import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Markdown from 'react-markdown';
import { Diff, Hunk, parseDiff } from 'react-diff-view';
import 'react-diff-view/style/index.css';
import './style.css';

function TurnDiff({ file, patch }) {
  const parsed = parseDiff(`diff --git a/${file} b/${file}\n${patch}`)[0];
  return (
    <section>
      <h3>{file}</h3>
      {parsed?.hunks.length ? (
        <div className="patch-table">
          <Diff viewType="unified" diffType={parsed.type} hunks={parsed.hunks}>
            {hunks => hunks.map(hunk => <Hunk key={hunk.content} hunk={hunk} />)}
          </Diff>
        </div>
      ) : <pre aria-label={`Diff de ${file}`}>{patch}</pre>}
    </section>
  );
}

async function invoke(operation, input) {
  const response = await fetch('/runtime', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      protocol: 'ontahi.runtime', version: 1, kind: 'request', id: crypto.randomUUID(), family: 'operation',
      body: { version: 1, kind: 'invoke', operationId: `Conversation.${operation}`, input },
    }),
  });
  const envelope = await response.json();
  const result = envelope.body?.result;
  if (!response.ok || !result?.ok) throw new Error('No se pudo completar la solicitud.');
  return result.value;
}

function App() {
  const [state, setState] = useState(null);
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [runningTests, setRunningTests] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [files, setFiles] = useState([]);
  const [selected, setSelected] = useState('');
  const [codeError, setCodeError] = useState(false);
  const generation = useRef(0);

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
        if (showCode && active) {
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
  }, [showCode]);

  async function submit(event, operation, input, clear) {
    event.preventDefault();
    if (working || !input.text.trim()) return;
    generation.current++;
    setWorking(true);
    setError('');
    try {
      await invoke(operation, { ...input, text: input.text.trim() });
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

  const messages = state?.messages ?? [];
  const testing = runningTests || state?.testing;
  const result = state?.testResult;
  const current = files.find(file => file.file === selected) ?? files[0];

  return (
    <main className={showCode ? 'with-code' : undefined}>
      <header className="masthead">
        <div className="identity">
          <img className="brand" src="/wollok.png" alt="" width="40" height="40" />
          <div><h1>WollokIA</h1><p className="muted">Práctica local de diseño con Wollok</p></div>
        </div>
        <div className="actions">
          <button className="secondary" aria-pressed={showCode} onClick={() => setShowCode(value => !value)}>Código</button>
          <button className="secondary" onClick={runTests} disabled={working || offline || !state || state.busy || testing}>
            {testing ? 'Corriendo tests…' : 'Correr tests'}
          </button>
        </div>
      </header>
      <div className="workspace-layout">
      <div className="conversation-pane">
      {offline && <p role="alert">No se pudo conectar con el backend local. Reintentando…</p>}
      <section aria-label="Conversación">
        {messages.map((message, index) => {
          const changes = messages[index + 1]?.turnId !== message.turnId && state.diffs?.[message.turnId];
          return (
            <React.Fragment key={message.id}>
              <article className={message.role === 'user' ? 'student' : 'assistant'}>
                <strong>{message.role === 'user' ? 'Vos' : 'Asistente'}</strong>
                {message.role === 'user' ? <p>{message.text}</p> :
                  <Markdown skipHtml disallowedElements={['img']}>{message.text}</Markdown>}
              </article>
              {changes && changes.length > 0 && (
                <details className="diff" open>
                  <summary>Cambios del turno · {changes.length} {changes.length === 1 ? 'archivo' : 'archivos'}</summary>
                  {changes.map(change => <TurnDiff key={change.file} {...change} />)}
                </details>
              )}
            </React.Fragment>
          );
        })}
      </section>
      {(testing || (state?.busy && !state.question && !state.error)) &&
        <p role="status" className="activity"><span aria-hidden="true" />
          {testing ? 'Ejecutando Wollok CLI…' : 'El asistente está trabajando…'}
        </p>}
      {(error || state?.error) && <p role="alert">{error || state.error}</p>}
      {state?.question ? (
        <form onSubmit={event => submit(event, 'answer', { questionId: state.question.id, text: answer }, setAnswer)}>
          <label htmlFor="answer">{state.question.text}</label>
          <input id="answer" value={answer} onChange={event => setAnswer(event.target.value)} maxLength={500} required />
          <button disabled={working || offline || !answer.trim()}>Responder</button>
        </form>
      ) : (
        <form onSubmit={event => submit(event, 'send', { text }, setText)}>
          <label htmlFor="message">Mensaje</label>
          <textarea id="message" rows={3} value={text} onChange={event => setText(event.target.value)} maxLength={8000} required />
          <button disabled={working || offline || !state || state.busy || testing || !text.trim()}>Enviar</button>
        </form>
      )}
      {result && (
        <section className="test-result" aria-label="Resultado de los tests">
          <h2>{({ passed: 'Tests exitosos', failed: 'Fallaron los tests', empty: 'No se encontraron tests', error: 'No se pudieron ejecutar los tests' })[result.status]}</h2>
          {result.stale && <p className="muted">El código cambió. Volvé a correr los tests para verificarlo.</p>}
          {result.code !== null && <p className="muted">Código de salida: {result.code}</p>}
          {result.output && <pre>{result.output}</pre>}
        </section>
      )}
      </div>
      {showCode && (
        <aside className="code-pane" aria-label="Código actual">
          <label htmlFor="code-file">Código actual</label>
          {codeError && <p role="alert">No se pudo leer el código actual.</p>}
          {current && <>
            <select id="code-file" value={current.file} onChange={event => setSelected(event.target.value)}>
              {files.map(({ file }) => <option key={file}>{file}</option>)}
            </select>
            <pre><code>{current.text}</code></pre>
          </>}
        </aside>
      )}
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);

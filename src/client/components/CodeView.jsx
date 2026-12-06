import React, { useEffect, useRef, useState } from 'react';
import { createHighlighterCore } from 'shiki/core';
import { createOnigurumaEngine } from 'shiki/engine/oniguruma';
import dark from '@shikijs/themes/github-dark';
import light from '@shikijs/themes/github-light';
import { wollokLanguage } from 'shiki-lang-wollok';

let highlighter;
function loadHighlighter() {
  highlighter ??= createHighlighterCore({
    themes: [light, dark],
    langs: [wollokLanguage],
    engine: createOnigurumaEngine(import('shiki/wasm')),
  });
  return highlighter;
}

export function CodeView({ text, file, lineNumbers = true, target }) {
  const [highlight, setHighlight] = useState(null);
  const destination = useRef(null);
  const targetLine = target?.file === file ? target.line : undefined;
  useEffect(() => {
    if (targetLine) destination.current?.scrollIntoView({ block: 'center' });
  }, [target, targetLine]);
  useEffect(() => {
    let current = true;
    loadHighlighter().then(engine => {
      if (current) setHighlight({
        text,
        lines: engine.codeToTokensWithThemes(text, {
          lang: 'wollok', themes: { light: 'github-light', dark: 'github-dark' },
        }),
      });
    }).catch(() => {});
    return () => { current = false; };
  }, [text]);
  const lines = highlight?.text === text ? highlight.lines : text.split('\n').map(content => [{ content }]);

  return (
    <pre className={lineNumbers ? 'source' : 'source source-snippet'} aria-label={file}><code>
      {lines.map((line, number) => (
        <span className={targetLine === number + 1 ? 'source-line source-target' : 'source-line'} key={number}
          ref={targetLine === number + 1 ? destination : undefined}>
          {lineNumbers && <span className="line-number" aria-hidden="true">{number + 1}</span>}
          <span>{line.map(({ content, variants }, index) =>
            <span className="source-token" key={index} style={{
              '--token-light': variants?.light?.color, '--token-dark': variants?.dark?.color,
            }}>{content}</span>)}</span>
          {'\n'}
        </span>
      ))}
    </code></pre>
  );
}

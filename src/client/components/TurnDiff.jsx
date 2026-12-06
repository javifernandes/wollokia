import React from 'react';
import { Diff, Hunk, parseDiff } from 'react-diff-view';
import 'react-diff-view/style/index.css';

export const TurnDiff = React.memo(function TurnDiff({ file, patch }) {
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

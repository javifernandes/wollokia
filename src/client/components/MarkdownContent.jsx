import React from 'react';
import Markdown from 'react-markdown';
import { CodeView } from './CodeView.jsx';

function MarkdownBlock({ children }) {
  const code = React.isValidElement(children) && children.type === 'code' ? children.props : null;
  const language = code?.className?.match(/\blanguage-([\w-]+)/)?.[1]?.toLowerCase();
  if (typeof code?.children !== 'string' || (language && !['wollok', 'wlk', 'wtest', 'wpgm'].includes(language))) {
    return <pre>{children}</pre>;
  }
  return <CodeView file="Bloque de código Wollok" text={code.children.replace(/\n$/, '')} lineNumbers={false} />;
}

const markdownComponents = { pre: MarkdownBlock };

export function MarkdownContent({ children }) {
  return <Markdown skipHtml disallowedElements={['img']} components={markdownComponents}>{children}</Markdown>;
}

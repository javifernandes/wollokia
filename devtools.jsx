import React from 'react';
import { createDiagnosticRuntimeTransportRouter } from '@ontahi/devtools';
import { OntahiDevtools } from '@ontahi/devtools/react';

const backgroundOperations = new Set(['Conversation.inspect', 'Conversation.readCode']);

export function createDevtools(request) {
  const transport = createDiagnosticRuntimeTransportRouter({
    diagnostics: {
      capacity: 200,
      capturePayloads: true,
      redact: body => {
        // Keep names and outcomes available in Activity without retaining the exercise or chat.
        if (body?.kind === 'invoke') return { kind: body.kind, operationId: body.operationId };
        if (body?.kind === 'invocation-result') {
          return { kind: body.kind, result: { ok: body.result.ok, kind: body.result.kind } };
        }
        return undefined;
      },
    },
    transports: { http: { descriptor: { kind: 'fetch' }, request } },
  });
  return {
    request: envelope => backgroundOperations.has(envelope.body?.operationId)
      ? request(envelope) : transport.request(envelope),
    panel: (
      <div className="ontahi-devtools">
        <OntahiDevtools runtimeTransport={transport} console={false} />
      </div>
    ),
  };
}

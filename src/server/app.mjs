import { fileURLToPath } from 'node:url';
import { createInMemoryDataGraphStorage } from '@ontahi/core';
import { createApplicationRuntimeProtocol, inProcessTasks, ontahi } from '@ontahi/core/runtime/server';
import { ontahiExpress } from '@ontahi/runtime-express';
import { createExpressRuntimeProtocolWebSocketServer } from '@ontahi/runtime-express/runtime-protocol';
import express from 'express';
import { createConversation } from './conversation/service.mjs';
import { conversationEntity } from './entities/conversation.ts';

export function createWollokia({ agent, origin, workspace, storage, taskStorage, devtools = false, frontend }) {
  const principal = { kind: 'user', subject: 'wollokia-local' };
  const conversation = createConversation({
    agent, workspace, storage,
    getRun: run => application.getTaskSnapshot(run),
    respondToRun: (run, response) => application.respondToTaskInteraction(run, response, {
      actor: { kind: principal.kind, id: principal.subject },
    }),
  });
  const application = ontahi({
    storage: createInMemoryDataGraphStorage(), entities: [conversationEntity(conversation, workspace)],
    tasks: inProcessTasks({ storage: taskStorage }),
  });
  const receiver = createApplicationRuntimeProtocol({ application, policies: [] });
  const app = express();
  app.disable('x-powered-by');
  app.use((request, response, next) => {
    if (request.get('host') !== new URL(origin).host ||
        (request.method !== 'GET' && request.get('origin') !== origin)) {
      response.sendStatus(403);
      return;
    }
    next();
  });
  app.get('/wollokia-config', (_request, response) =>
    response.set('Cache-Control', 'no-store').json({ devtools }));
  app.use(ontahiExpress(application, {
    legacyRuntimeEndpoints: false,
    runtimeProtocol: { receiver, context: () => ({ principal }) },
  }));
  app.use(frontend ?? express.static(fileURLToPath(new URL('../../dist', import.meta.url))));
  app.observeRuns = server => createExpressRuntimeProtocolWebSocketServer({
    server, receiver, context: () => ({ principal }),
    authorizeUpgrade: request => request.headers.origin === origin && request.headers.host === new URL(origin).host,
  });
  return app;
}

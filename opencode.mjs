export function openCode({ origin, directory, authorization, model, request = fetch }) {
  const endpoint = new URL(origin);
  if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1') {
    throw new Error('OpenCode debe escuchar en http://127.0.0.1.');
  }

  async function call(path, body) {
    const url = new URL(path, endpoint);
    url.searchParams.set('directory', directory);
    const response = await request(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(authorization ? { authorization } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`OpenCode: ${path} devolvió HTTP ${response.status}.`);
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  return {
    async check() {
      const agents = await call('/agent');
      const agent = agents.find(candidate => candidate.name === 'estudiante');
      const rule = agent?.permission?.filter(rule => rule.permission === 'question' && rule.pattern === '*').at(-1);
      if (rule?.action !== 'allow') {
        throw new Error('El agente estudiante necesita habilitar question. Revisá el adapter del proyecto.');
      }
    },
    create: () => call('/session', { title: 'WollokIA local' }),
    send: (session, text) => call(`/session/${session}/prompt_async`, {
      agent: 'estudiante',
      model,
      tools: { question: true },
      parts: [{ type: 'text', text }],
    }),
    async snapshot(session) {
      const [messages, questions, statuses] = await Promise.all([
        call(`/session/${session}/message`), call('/question'), call('/session/status'),
      ]);
      const user = messages.findLast(({ info }) => info.role === 'user');
      const assistant = messages.findLast(({ info }) => info.role === 'assistant' && info.parentID === user?.info.id);
      return {
        turnId: user?.info.id,
        finished: Boolean(assistant?.info.error || (assistant?.info.time?.completed &&
          assistant.info.finish && assistant.info.finish !== 'tool-calls')),
        messages: messages.flatMap(({ info, parts }) =>
          parts.filter(part => part.type === 'text' && !part.synthetic && !part.ignored)
            .map(part => ({ id: part.id, role: info.role, turnId: info.parentID ?? info.id, text: part.text }))),
        error: messages.at(-1)?.info.error ? 'OpenCode no pudo completar el turno.' : '',
        question: questions.find(question => question.sessionID === session),
        busy: ['busy', 'retry'].includes(statuses[session]?.type),
      };
    },
    async answer(session, questionId, answer) {
      const questions = await call('/question');
      const pending = questions.find(question => question.id === questionId && question.sessionID === session);
      if (!pending) throw new Error('La pregunta ya no está pendiente.');
      const [question] = pending.questions;
      if (pending.questions.length !== 1 || question.options.length !== 0 || question.custom === false) {
        throw new Error('Esta versión de WollokIA sólo admite una pregunta abierta.');
      }
      if (await call(`/question/${questionId}/reply`, { answers: [[answer]] }) !== true) {
        throw new Error('OpenCode no confirmó la respuesta.');
      }
    },
  };
}

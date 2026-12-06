import { field, graphSchema as schema } from '@ontahi/core/data-graph';
import { entity } from '@ontahi/core/entity';
import { Effect } from 'effect';
import type { createConversation } from '../conversation/service.mjs';
import type { wollokWorkspace } from '../workspace.mjs';

export function conversationEntity(
  conversation: ReturnType<typeof createConversation>,
  workspace: ReturnType<typeof wollokWorkspace>,
) {
  return entity({
    name: 'Conversation',
    fields: { id: field.id() },
    domainOperationDefaults: { authority: 'server', exposure: 'bridge' },
    operations: ({ operation }) => ({
      inspect: operation({
        output: schema.json(),
        run: () => Effect.promise(conversation.inspect),
      }),
      send: operation({
        input: schema.object({ text: schema.nonEmptyString() }),
        durable: {
          runtime: 'in-process',
          progress: schema.object({ phase: schema.string(), message: schema.string() }),
          finalOutput: schema.boolean(),
        },
        run: (input, context) => Effect.promise(signal => conversation.send(
          input,
          { taskId: context.taskId, runId: context.runId },
          ({ phase, messages }) => Effect.runPromise(context.progress({
            phase,
            // The published Runtime Protocol only accepts phase, message and percent.
            message: JSON.stringify(messages),
          }), { signal }),
          signal,
        )),
      }),
      answer: operation({
        input: schema.object({ questionId: schema.nonEmptyString(), text: schema.nonEmptyString() }),
        output: schema.boolean(),
        run: input => Effect.promise(() => conversation.answer(input)),
      }),
      runTests: operation({
        output: schema.boolean(),
        run: () => Effect.promise(() => conversation.runTests()),
      }),
      runTest: operation({
        input: schema.object({ testId: schema.nonEmptyString() }),
        output: schema.boolean(),
        run: ({ testId }) => Effect.promise(() => conversation.runTests(testId)),
      }),
      listTests: operation({
        output: schema.json(),
        run: () => Effect.promise(() => workspace.listTests()),
      }),
      readCode: operation({
        output: schema.json(),
        run: () => Effect.promise(async () => [...await workspace.snapshot()].map(([file, text]) => ({ file, text }))),
      }),
      readExercise: operation({
        output: schema.nullable(schema.string()),
        run: () => Effect.promise(() => workspace.exercise()),
      }),
    }),
  });
}

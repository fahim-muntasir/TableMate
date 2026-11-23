import {
  ToolLoopAgent,
  stepCountIs,
  type LanguageModel,
  type ToolSet,
} from 'ai';
import { z } from 'zod';
import { WAITER_INSTRUCTIONS } from './instructions.js';

export const WAITER_AGENT_NAME = 'TableMate Restaurant Waiter';

export interface WaiterAgentOptions {
  readonly tools: ToolSet;
  readonly model: LanguageModel;
  readonly maxSteps?: number;
}

const waiterCallOptionsSchema = z.strictObject({
  sessionId: z.string().trim().min(1).max(128),
});

/** Creates the single Gemini-backed tool-loop agent used by TableMate. */
export function createWaiterAgent({
  tools,
  model,
  maxSteps = 12,
}: WaiterAgentOptions): ToolLoopAgent<{ sessionId: string }, ToolSet> {
  return new ToolLoopAgent<{ sessionId: string }, ToolSet>({
    id: WAITER_AGENT_NAME,
    instructions: WAITER_INSTRUCTIONS,
    tools,
    model,
    stopWhen: stepCountIs(maxSteps),
    toolCallConcurrency: 1,
    callOptionsSchema: waiterCallOptionsSchema,
    prepareCall: ({ options, ...call }) => ({
      ...call,
      toolsContext: {
        add_to_cart: { sessionId: options.sessionId },
        remove_from_cart: { sessionId: options.sessionId },
        update_cart_quantity: { sessionId: options.sessionId },
        get_cart: { sessionId: options.sessionId },
        create_order_draft: { sessionId: options.sessionId },
        get_order: { sessionId: options.sessionId },
        validate_order: { sessionId: options.sessionId },
      },
    }),
  });
}

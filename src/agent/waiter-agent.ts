import { Agent, type Model, type Tool } from '@openai/agents';
import { WAITER_INSTRUCTIONS } from './instructions.js';

export const WAITER_AGENT_NAME = 'TableMate Restaurant Waiter';

export interface WaiterAgentOptions {
  readonly tools: readonly Tool<unknown>[];
  /** A configured model name or model instance. Omit to use the SDK default. */
  readonly model?: string | Model | undefined;
}

/**
 * Creates the single agent used by TableMate. The factory accepts tools and an
 * optional model so tests can inject a scripted model and production code can
 * pass the validated OPENAI_MODEL value without hardcoding a model name.
 */
export function createWaiterAgent({
  tools,
  model,
}: WaiterAgentOptions): Agent<unknown> {
  return new Agent<unknown>({
    name: WAITER_AGENT_NAME,
    instructions: WAITER_INSTRUCTIONS,
    tools: [...tools],
    ...(model === undefined ? {} : { model }),
  });
}

import {
  ToolLoopAgent,
  stepCountIs,
  type LanguageModel,
  type ToolSet,
} from 'ai';
import { WAITER_INSTRUCTIONS } from './instructions.js';

export const WAITER_AGENT_NAME = 'TableMate Restaurant Waiter';

export interface WaiterAgentOptions {
  readonly tools: ToolSet;
  readonly model: LanguageModel;
  readonly maxSteps?: number;
}

/** Creates the single Gemini-backed tool-loop agent used by TableMate. */
export function createWaiterAgent({
  tools,
  model,
  maxSteps = 12,
}: WaiterAgentOptions): ToolLoopAgent<never, ToolSet> {
  return new ToolLoopAgent<never, ToolSet>({
    id: WAITER_AGENT_NAME,
    instructions: WAITER_INSTRUCTIONS,
    tools,
    model,
    stopWhen: stepCountIs(maxSteps),
    toolCallConcurrency: 1,
  });
}

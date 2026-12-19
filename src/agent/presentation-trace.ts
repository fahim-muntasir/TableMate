import type { PresentationToolTraceEntry } from '../services/presentation.service.js';

interface ToolResultLike {
  readonly toolName: string;
  readonly input: unknown;
  readonly output: unknown;
}

interface StepLike {
  readonly toolResults: readonly ToolResultLike[];
}

/**
 * Flattens completed tool results from one or more agent steps into the shape
 * consumed by the deterministic presentation builder. Content, reasoning, and
 * provider metadata are deliberately excluded.
 */
export function collectPresentationToolTrace(
  steps: readonly StepLike[],
): PresentationToolTraceEntry[] {
  const trace: PresentationToolTraceEntry[] = [];

  for (const step of steps) {
    for (const result of step.toolResults) {
      trace.push({
        toolName: result.toolName,
        input: result.input,
        output: result.output,
      });
    }
  }

  return trace;
}

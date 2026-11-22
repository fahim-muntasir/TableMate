import { setTracingDisabled } from '@openai/agents';

// Tests never call a live model, and they must never export traces.
process.env.OPENAI_AGENTS_DISABLE_TRACING = '1';
setTracingDisabled(true);

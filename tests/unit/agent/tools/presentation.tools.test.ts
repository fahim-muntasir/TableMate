import { describe, expect, it } from 'vitest';
import {
  createPresentationTools,
  offerReplyChoicesParameters,
} from '../../../../src/agent/tools/index.js';
import type { ToolResult } from '../../../../src/agent/tools/result.js';
import { createPresentationService } from '../../../../src/services/presentation.service.js';

type ExecutableTool = {
  execute(
    input: never,
    options: {
      toolCallId: string;
      messages: unknown[];
      context: Record<string, never>;
    },
  ): Promise<ToolResult<unknown>> | ToolResult<unknown>;
};

const presentationService = createPresentationService();
const tools = createPresentationTools({ presentationService });

async function invoke(input: unknown): Promise<ToolResult<unknown>> {
  const tool = tools.offer_reply_choices as unknown as ExecutableTool;
  return await tool.execute(input as never, {
    toolCallId: 'call_test',
    messages: [],
    context: {},
  });
}

describe('presentation agent tools', () => {
  it('uses a strict bounded schema and accepts no session, price, or confirmation fields', () => {
    expect(
      offerReplyChoicesParameters.safeParse({
        choices: [{ label: 'Menu', message: 'Show me the menu.' }],
      }).success,
    ).toBe(true);
    expect(
      offerReplyChoicesParameters.safeParse({ choices: [] }).success,
    ).toBe(false);
    expect(
      offerReplyChoicesParameters.safeParse({
        choices: Array.from({ length: 5 }, (_, index) => ({
          label: `Choice ${index}`,
          message: `Message ${index}`,
        })),
      }).success,
    ).toBe(false);
    expect(
      offerReplyChoicesParameters.safeParse({
        choices: [{ label: 'Menu', message: 'Show me the menu.', extra: true }],
      }).success,
    ).toBe(false);
    expect(
      offerReplyChoicesParameters.safeParse({
        choices: [{ label: 'Yes', message: 'yes', confirmationId: 'conf_x' }],
      }).success,
    ).toBe(false);
    expect(
      offerReplyChoicesParameters.safeParse({
        choices: [{ label: 'Menu', message: 'Show me the menu.' }],
        sessionId: 'session_00000000-0000-4000-8000-000000000001',
      }).success,
    ).toBe(false);
    expect(tools.offer_reply_choices.strict).toBe(true);
    expect(tools.offer_reply_choices.description).toMatch(/Never use this to confirm/i);
  });

  it('returns validated reply choices in the tool envelope', async () => {
    await expect(
      invoke({
        choices: [
          { label: 'Show starters', message: 'Show me the starters.' },
          { label: 'Ask about allergies', message: 'What allergens are in this?' },
        ],
      }),
    ).resolves.toEqual({
      ok: true,
      data: {
        choices: [
          { label: 'Show starters', message: 'Show me the starters.' },
          { label: 'Ask about allergies', message: 'What allergens are in this?' },
        ],
      },
    });
  });

  it('maps unexpected service failures to a safe internal error envelope', async () => {
    const failingTools = createPresentationTools({
      presentationService: {
        ...presentationService,
        replyChoices() {
          throw new Error('secret stack detail');
        },
      },
    });
    const tool = failingTools.offer_reply_choices as unknown as ExecutableTool;

    const result = await tool.execute(
      { choices: [{ label: 'Menu', message: 'Show me the menu.' }] } as never,
      { toolCallId: 'call_test', messages: [], context: {} },
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Something went wrong. Please try again.',
        retryable: true,
      },
    });
    expect(JSON.stringify(result)).not.toContain('secret');
  });
});

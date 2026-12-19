import { describe, expect, it } from 'vitest';
import {
  createConversationHistoryService,
  projectConversationHistory,
} from '../../../src/services/conversation-history.service.js';
import {
  SessionNotFoundError,
  type ConversationSession,
} from '../../../src/session/conversation-session-store.js';

type Messages = ConversationSession['messages'];

function messages(...values: unknown[]): Messages {
  return values as unknown as Messages;
}

describe('projectConversationHistory', () => {
  it('keeps user and assistant string content in order', () => {
    expect(
      projectConversationHistory(
        messages(
          { role: 'user', content: 'Hello' },
          { role: 'assistant', content: 'Welcome to TableMate Bistro.' },
        ),
      ),
    ).toEqual([
      { role: 'user', text: 'Hello' },
      { role: 'assistant', text: 'Welcome to TableMate Bistro.' },
    ]);
  });

  it('keeps only text parts from an assistant message', () => {
    const projected = projectConversationHistory(
      messages({
        role: 'assistant',
        content: [
          { type: 'text', text: 'Here is a recommendation.' },
          {
            type: 'tool-call',
            toolCallId: 'call_1',
            toolName: 'search_restaurant_knowledge',
            input: { query: 'vegan' },
          },
          { type: 'reasoning', text: 'internal reasoning' },
        ],
      }),
    );

    expect(projected).toEqual([
      { role: 'assistant', text: 'Here is a recommendation.' },
    ]);
  });

  it('drops system, tool, reasoning, file, image, and custom content', () => {
    const projected = projectConversationHistory(
      messages(
        { role: 'system', content: 'You are a waiter.' },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call_1',
              toolName: 'search_restaurant_knowledge',
              output: {
                type: 'text',
                value: 'document 42 similarity 0.9',
              },
            },
          ],
        },
        {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'thinking' },
            { type: 'file', data: 'AAAA', mediaType: 'image/png' },
            { type: 'custom', kind: 'secret', value: 'hidden' },
          ],
        },
      ),
    );

    expect(projected).toEqual([]);
  });

  it('drops parts that are text-typed but carry non-string text', () => {
    expect(
      projectConversationHistory(
        messages({
          role: 'assistant',
          content: [
            { type: 'text', text: 42 },
            { type: 'text', text: 'Visible' },
          ],
        }),
      ),
    ).toEqual([{ role: 'assistant', text: 'Visible' }]);
  });

  it('drops empty and whitespace-only text and trims the rest', () => {
    expect(
      projectConversationHistory(
        messages(
          { role: 'user', content: '   ' },
          { role: 'assistant', content: '  Hello there.  ' },
          { role: 'assistant', content: [] },
        ),
      ),
    ).toEqual([{ role: 'assistant', text: 'Hello there.' }]);
  });

  it('joins multiple text parts with a newline', () => {
    expect(
      projectConversationHistory(
        messages({
          role: 'assistant',
          content: [
            { type: 'text', text: 'First line.' },
            { type: 'text', text: 'Second line.' },
          ],
        }),
      ),
    ).toEqual([{ role: 'assistant', text: 'First line.\nSecond line.' }]);
  });

  it('does not mutate its input', () => {
    const input = messages(
      { role: 'user', content: 'Hello' },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'Hi' }],
      },
    );
    const snapshot = structuredClone(input);

    projectConversationHistory(input);

    expect(input).toEqual(snapshot);
  });

  it('keeps valid assistant presentation blocks aligned with messages', () => {
    const blocks = [{ type: 'text', text: 'Helpful note.' }];
    const projected = projectConversationHistory(
      messages(
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi there.' },
      ),
      [null, blocks],
    );

    expect(projected).toEqual([
      { role: 'user', text: 'Hello' },
      { role: 'assistant', text: 'Hi there.', blocks },
    ]);
  });

  it('degrades malformed stored blocks to text-only history', () => {
    const projected = projectConversationHistory(
      messages(
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi there.' },
      ),
      [null, [{ type: 'html', html: '<script>alert(1)</script>' }]],
    );

    expect(projected).toEqual([
      { role: 'user', text: 'Hello' },
      { role: 'assistant', text: 'Hi there.' },
    ]);
    expect(projected[1]).not.toHaveProperty('blocks');
  });

  it('never attaches presentation blocks to user messages', () => {
    const projected = projectConversationHistory(
      messages(
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi.' },
      ),
      [[{ type: 'text', text: 'Injected.' }], null],
    );

    expect(projected).toEqual([
      { role: 'user', text: 'Hello' },
      { role: 'assistant', text: 'Hi.' },
    ]);
  });
});

describe('conversation history service', () => {
  const sessionId = 'session_00000000-0000-4000-8000-000000000001';

  it('returns the projected history for an existing session', async () => {
    const service = createConversationHistoryService({
      sessionStore: {
        getSession: async () => ({
          sessionId,
          messages: messages(
            { role: 'user', content: 'Hello' },
            { role: 'assistant', content: 'Hi there.' },
          ),
        }),
      },
    });

    await expect(service.getHistory(sessionId)).resolves.toEqual([
      { role: 'user', text: 'Hello' },
      { role: 'assistant', text: 'Hi there.' },
    ]);
  });

  it('projects stored session presentations into history', async () => {
    const blocks = [{ type: 'notice', tone: 'info', text: 'Mock allergen data.' }];
    const service = createConversationHistoryService({
      sessionStore: {
        getSession: async () => ({
          sessionId,
          messages: messages(
            { role: 'user', content: 'Hello' },
            { role: 'assistant', content: 'Hi there.' },
          ),
          presentations: [null, blocks],
        }),
      },
    });

    await expect(service.getHistory(sessionId)).resolves.toEqual([
      { role: 'user', text: 'Hello' },
      { role: 'assistant', text: 'Hi there.', blocks },
    ]);
  });

  it('returns null when the session no longer exists', async () => {
    const service = createConversationHistoryService({
      sessionStore: {
        getSession: async () => {
          throw new SessionNotFoundError();
        },
      },
    });

    await expect(service.getHistory(sessionId)).resolves.toBeNull();
  });

  it('propagates unexpected store failures', async () => {
    const failure = new Error('database unavailable');
    const service = createConversationHistoryService({
      sessionStore: {
        getSession: async () => {
          throw failure;
        },
      },
    });

    await expect(service.getHistory(sessionId)).rejects.toBe(failure);
  });
});

import type { ModelMessage } from 'ai';
import { describe, expect, it } from 'vitest';
import {
  InvalidSessionIdError,
  SessionIdCollisionError,
  SessionNotFoundError,
  createConversationSessionStore,
  type ConversationSessionStore,
} from '../../../src/session/conversation-session-store.js';
import { createInMemorySessionRepository } from '../../helpers/in-memory-repositories.js';

const SESSION_UUID_A = '00000000-0000-4000-8000-000000000001';
const SESSION_UUID_B = '00000000-0000-4000-8000-000000000002';
const firstMessages: readonly ModelMessage[] = [
  { role: 'user', content: 'Remember that I prefer vegetarian food.' },
  {
    role: 'assistant',
    content: [{ type: 'text', text: 'I will keep that in mind.' }],
  },
];

function createStore(createId: () => string): ConversationSessionStore {
  return createConversationSessionStore({
    repository: createInMemorySessionRepository(),
    createId,
  });
}

describe('ConversationSessionStore', () => {
  it('creates distinct sessions with empty conversation histories', async () => {
    const ids = [SESSION_UUID_A, SESSION_UUID_B];
    const store = createStore(() => ids.shift() ?? '');

    const first = await store.createSession();
    const second = await store.createSession();

    expect(first.sessionId).toBe(`session_${SESSION_UUID_A}`);
    expect(second.sessionId).toBe(`session_${SESSION_UUID_B}`);
    expect(first.messages).toEqual([]);
    expect(second.messages).toEqual([]);
  });

  it('updates and retrieves SDK-validated conversation messages', async () => {
    const store = createStore(() => SESSION_UUID_A);
    const sessionId = (await store.createSession()).sessionId;

    const updated = await store.updateSession(sessionId, firstMessages);

    expect(updated.messages).toEqual(firstMessages);
    expect((await store.getSession(sessionId)).messages).toEqual(firstMessages);
  });

  it('appends messages without replacing existing history', async () => {
    const store = createStore(() => SESSION_UUID_A);
    const sessionId = (await store.createSession()).sessionId;
    await store.updateSession(sessionId, firstMessages);

    await store.appendMessages(sessionId, [
      { role: 'user', content: 'One more thing.' },
    ]);

    expect((await store.getSession(sessionId)).messages).toEqual([
      ...firstMessages,
      { role: 'user', content: 'One more thing.' },
    ]);
  });

  it('keeps updates isolated to the addressed session', async () => {
    const ids = [SESSION_UUID_A, SESSION_UUID_B];
    const store = createStore(() => ids.shift() ?? '');
    const sessionA = (await store.createSession()).sessionId;
    const sessionB = (await store.createSession()).sessionId;

    await store.updateSession(sessionA, firstMessages);

    expect((await store.getSession(sessionA)).messages).toEqual(firstMessages);
    expect((await store.getSession(sessionB)).messages).toEqual([]);
  });

  it('clears a session and its history', async () => {
    const store = createStore(() => SESSION_UUID_A);
    const sessionId = (await store.createSession()).sessionId;
    await store.updateSession(sessionId, firstMessages);

    await expect(store.clearSession(sessionId)).resolves.toBe(true);
    await expect(store.getSession(sessionId)).rejects.toThrow(SessionNotFoundError);
    await expect(store.clearSession(sessionId)).resolves.toBe(false);
  });

  it('rejects malformed, missing, and unknown session IDs safely', async () => {
    const store = createStore(() => SESSION_UUID_A);

    await expect(store.getSession('bad-id')).rejects.toThrow(InvalidSessionIdError);
    await expect(
      store.getSession(undefined as unknown as string),
    ).rejects.toThrow(InvalidSessionIdError);
    await expect(store.getSession(`session_${SESSION_UUID_B}`)).rejects.toThrow(
      SessionNotFoundError,
    );
    await expect(
      store.updateSession(`session_${SESSION_UUID_B}`, []),
    ).rejects.toThrow(SessionNotFoundError);
    await expect(
      store.appendMessages(`session_${SESSION_UUID_B}`, [
        { role: 'user', content: 'Hello' },
      ]),
    ).rejects.toThrow(SessionNotFoundError);
  });

  it('rejects a colliding generated session ID', async () => {
    const store = createStore(() => SESSION_UUID_A);
    await store.createSession();

    await expect(store.createSession()).rejects.toThrow(SessionIdCollisionError);
  });

  it('rejects messages that do not match the installed AI SDK schema', async () => {
    const store = createStore(() => SESSION_UUID_A);
    const sessionId = (await store.createSession()).sessionId;

    await expect(
      store.updateSession(sessionId, [
        { role: 'customer' } as unknown as ModelMessage,
      ]),
    ).rejects.toThrow();
    expect((await store.getSession(sessionId)).messages).toEqual([]);
  });

  it('round-trips optional presentation metadata aligned with messages', async () => {
    const store = createStore(() => SESSION_UUID_A);
    const sessionId = (await store.createSession()).sessionId;
    const blocks = [{ type: 'text', text: 'Helpful note.' }];

    await store.appendMessages(
      sessionId,
      [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi there.' },
      ],
      [null, blocks],
    );

    const session = await store.getSession(sessionId);
    expect(session.messages).toHaveLength(2);
    expect(session.presentations).toEqual([null, blocks]);
  });

  it('omits presentation metadata when no message carries blocks', async () => {
    const store = createStore(() => SESSION_UUID_A);
    const sessionId = (await store.createSession()).sessionId;

    await store.appendMessages(sessionId, firstMessages);

    await expect(store.getSession(sessionId)).resolves.not.toHaveProperty(
      'presentations',
    );
  });

  it('rejects misaligned presentations and blocks on non-assistant messages', async () => {
    const store = createStore(() => SESSION_UUID_A);
    const sessionId = (await store.createSession()).sessionId;

    await expect(
      store.appendMessages(
        sessionId,
        [{ role: 'user', content: 'Hello' }],
        [null, [{ type: 'text', text: 'Extra.' }]],
      ),
    ).rejects.toThrow(/align/i);

    await expect(
      store.appendMessages(
        sessionId,
        [
          { role: 'user', content: 'Hello' },
          { role: 'assistant', content: 'Hi.' },
        ],
        [[{ type: 'text', text: 'Injected.' }], null],
      ),
    ).rejects.toThrow(/assistant/i);

    await expect(store.getSession(sessionId)).resolves.toMatchObject({
      messages: [],
    });
  });
});

import type { ModelMessage } from 'ai';
import { describe, expect, it } from 'vitest';
import {
  ConversationSessionStore,
  InvalidSessionIdError,
  SessionIdCollisionError,
  SessionNotFoundError,
} from '../../../src/session/conversation-session-store.js';

const SESSION_UUID_A = '00000000-0000-4000-8000-000000000001';
const SESSION_UUID_B = '00000000-0000-4000-8000-000000000002';
const firstMessages: readonly ModelMessage[] = [
  { role: 'user', content: 'Remember that I prefer vegetarian food.' },
  {
    role: 'assistant',
    content: [{ type: 'text', text: 'I will keep that in mind.' }],
  },
];

describe('ConversationSessionStore', () => {
  it('creates distinct sessions with empty conversation histories', () => {
    const ids = [SESSION_UUID_A, SESSION_UUID_B];
    const store = new ConversationSessionStore({ createId: () => ids.shift() ?? '' });

    const first = store.createSession();
    const second = store.createSession();

    expect(first.sessionId).toBe(`session_${SESSION_UUID_A}`);
    expect(second.sessionId).toBe(`session_${SESSION_UUID_B}`);
    expect(first.messages).toEqual([]);
    expect(second.messages).toEqual([]);
  });

  it('updates and retrieves SDK-validated conversation messages', () => {
    const store = new ConversationSessionStore({ createId: () => SESSION_UUID_A });
    const sessionId = store.createSession().sessionId;

    const updated = store.updateSession(sessionId, firstMessages);

    expect(updated.messages).toEqual(firstMessages);
    expect(store.getSession(sessionId).messages).toEqual(firstMessages);
  });

  it('keeps updates isolated to the addressed session', () => {
    const ids = [SESSION_UUID_A, SESSION_UUID_B];
    const store = new ConversationSessionStore({ createId: () => ids.shift() ?? '' });
    const sessionA = store.createSession().sessionId;
    const sessionB = store.createSession().sessionId;

    store.updateSession(sessionA, firstMessages);

    expect(store.getSession(sessionA).messages).toEqual(firstMessages);
    expect(store.getSession(sessionB).messages).toEqual([]);
  });

  it('clears a session and its history', () => {
    const store = new ConversationSessionStore({ createId: () => SESSION_UUID_A });
    const sessionId = store.createSession().sessionId;
    store.updateSession(sessionId, firstMessages);

    expect(store.clearSession(sessionId)).toBe(true);
    expect(() => store.getSession(sessionId)).toThrow(SessionNotFoundError);
    expect(store.clearSession(sessionId)).toBe(false);
  });

  it('rejects malformed, missing, and unknown session IDs safely', () => {
    const store = new ConversationSessionStore({ createId: () => SESSION_UUID_A });

    expect(() => store.getSession('bad-id')).toThrow(InvalidSessionIdError);
    expect(() => store.getSession(undefined as unknown as string)).toThrow(
      InvalidSessionIdError,
    );
    expect(() => store.getSession(`session_${SESSION_UUID_B}`)).toThrow(
      SessionNotFoundError,
    );
    expect(() => store.updateSession(`session_${SESSION_UUID_B}`, [])).toThrow(
      SessionNotFoundError,
    );
  });

  it('rejects a colliding generated session ID', () => {
    const store = new ConversationSessionStore({ createId: () => SESSION_UUID_A });
    store.createSession();

    expect(() => store.createSession()).toThrow(SessionIdCollisionError);
  });

  it('rejects messages that do not match the installed AI SDK schema', () => {
    const store = new ConversationSessionStore({ createId: () => SESSION_UUID_A });
    const sessionId = store.createSession().sessionId;

    expect(() =>
      store.updateSession(sessionId, [{ role: 'customer' } as unknown as ModelMessage]),
    ).toThrow();
    expect(store.getSession(sessionId).messages).toEqual([]);
  });
});

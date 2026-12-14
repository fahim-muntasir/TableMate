import {
  apiErrorEnvelopeSchema,
  messageHistoryDataSchema,
  successEnvelopeSchema,
} from '@tablemate/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import type { TurnRunner } from '../../../src/http/message-routes.js';
import type { ConversationSession } from '../../../src/session/conversation-session-store.js';
import { createTestHttpApp, type TestHttpApp } from '../../helpers/http-app.js';
import {
  createWebGuestHarness,
  type WebGuestHarness,
} from '../../helpers/web-guest-harness.js';

const historyEnvelopeSchema = successEnvelopeSchema(messageHistoryDataSchema);

type Messages = ConversationSession['messages'];
function messages(...values: unknown[]): Messages {
  return values as unknown as Messages;
}

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

function cookieHeader(harness: WebGuestHarness, guestId?: string): string {
  const id = guestId ?? harness.cookie.createGuestId();
  return harness.cookie.serialize(id).split(';')[0] ?? '';
}

interface SessionHarness {
  readonly harness: WebGuestHarness;
  readonly cookie: string;
  readonly sessionId: string;
}

async function createSession(
  runner: TurnRunner = {
    runTurn: async () => ({ ok: true, text: 'Test reply.' }),
  },
  harness = createWebGuestHarness(),
): Promise<SessionHarness> {
  httpApp = await createTestHttpApp({
    webGuestSessions: harness.service,
    guestCookie: harness.cookie,
    runner,
    conversationHistory: harness.conversationHistory,
  });

  const cookie = cookieHeader(harness);
  const response = await httpApp.app.inject({
    method: 'POST',
    url: '/api/v1/sessions',
    headers: { cookie },
  });

  if (response.statusCode !== 200) {
    throw new Error('expected session creation to succeed');
  }

  const sessionId = [...harness.sessionRepository.sessions.keys()][0];
  if (sessionId === undefined) {
    throw new Error('expected an active session');
  }

  return { harness, cookie, sessionId };
}

function getHistory(cookie: string) {
  return httpApp!.app.inject({
    method: 'GET',
    url: '/api/v1/messages',
    headers: { cookie },
  });
}

describe('GET /api/v1/messages', () => {
  it('requires a valid signed guest cookie', async () => {
    const harness = createWebGuestHarness();
    httpApp = await createTestHttpApp({
      webGuestSessions: harness.service,
      guestCookie: harness.cookie,
      conversationHistory: harness.conversationHistory,
    });

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/messages',
      headers: { cookie: 'tm_guest=tampered' },
    });

    expect(response.statusCode).toBe(401);
    expect(apiErrorEnvelopeSchema.parse(response.json()).error.code).toBe(
      'UNAUTHORIZED',
    );
  });

  it('returns an empty history and creates nothing when no session exists', async () => {
    const harness = createWebGuestHarness();
    httpApp = await createTestHttpApp({
      webGuestSessions: harness.service,
      guestCookie: harness.cookie,
      conversationHistory: harness.conversationHistory,
    });

    const response = await getHistory(cookieHeader(harness));

    expect(response.statusCode).toBe(200);
    expect(historyEnvelopeSchema.parse(response.json())).toEqual({
      ok: true,
      data: { messages: [] },
    });
    expect(harness.customerRepository.customers.size).toBe(0);
    expect(harness.sessionRepository.sessions.size).toBe(0);
  });

  it('returns completed turns in order and persists across requests', async () => {
    let harness: WebGuestHarness | undefined;
    const runner: TurnRunner = {
      async runTurn(input, sessionId) {
        const text = `Answer to ${input}`;
        await harness!.sessionStore.appendMessages(sessionId!, [
          { role: 'user', content: input },
          { role: 'assistant', content: text },
        ]);
        return { ok: true, text };
      },
    };

    const created = await createSession(runner);
    harness = created.harness;

    for (const message of ['Hello', 'What is on the menu?']) {
      const response = await httpApp!.app.inject({
        method: 'POST',
        url: '/api/v1/messages',
        headers: { cookie: created.cookie },
        payload: { message },
      });
      expect(response.statusCode).toBe(200);
    }

    const expected = [
      { role: 'user', text: 'Hello' },
      { role: 'assistant', text: 'Answer to Hello' },
      { role: 'user', text: 'What is on the menu?' },
      { role: 'assistant', text: 'Answer to What is on the menu?' },
    ];

    const first = await getHistory(created.cookie);
    expect(first.statusCode).toBe(200);
    expect(historyEnvelopeSchema.parse(first.json()).data.messages).toEqual(
      expected,
    );

    const second = await getHistory(created.cookie);
    expect(historyEnvelopeSchema.parse(second.json()).data.messages).toEqual(
      expected,
    );
  });

  it('drops tool payloads, reasoning, provider options, and identifiers', async () => {
    const { harness, cookie, sessionId } = await createSession();

    await harness.sessionStore.appendMessages(
      sessionId,
      messages(
        { role: 'system', content: 'Internal instructions.' },
        { role: 'user', content: 'Do you have vegan options?' },
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'Yes, the vegetable samosa is vegan.',
              providerOptions: { google: { thoughtSignature: 'secret' } },
            },
            {
              type: 'tool-call',
              toolCallId: 'call_1',
              toolName: 'search_restaurant_knowledge',
              input: { query: 'vegan' },
            },
            { type: 'reasoning', text: 'internal reasoning' },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call_1',
              toolName: 'search_restaurant_knowledge',
              output: {
                type: 'text',
                value: 'documentId=doc_42 similarity=0.93',
              },
            },
          ],
        },
        { role: 'assistant', content: '' },
      ),
    );

    const response = await getHistory(cookie);

    expect(response.statusCode).toBe(200);
    expect(historyEnvelopeSchema.parse(response.json()).data.messages).toEqual([
      { role: 'user', text: 'Do you have vegan options?' },
      { role: 'assistant', text: 'Yes, the vegetable samosa is vegan.' },
    ]);

    for (const forbidden of [
      'session_',
      'guest_',
      'customerId',
      'call_1',
      'tool-call',
      'tool-result',
      'documentId',
      'similarity',
      'providerOptions',
      'reasoning',
      'Internal instructions',
    ]) {
      expect(response.body).not.toContain(forbidden);
    }
  });

  it('never mixes histories between guests', async () => {
    const harness = createWebGuestHarness();
    const app = await createTestHttpApp({
      webGuestSessions: harness.service,
      guestCookie: harness.cookie,
      conversationHistory: harness.conversationHistory,
    });
    httpApp = app;

    const cookieA = cookieHeader(harness);
    const cookieB = cookieHeader(harness);

    const sessionA = await harness.service.getSessionIdForWebGuest(
      harness.cookie.read(cookieA)!,
    );
    const sessionB = await harness.service.getSessionIdForWebGuest(
      harness.cookie.read(cookieB)!,
    );

    await harness.sessionStore.appendMessages(sessionA, [
      { role: 'user', content: 'Guest A private text' },
      { role: 'assistant', content: 'Reply to guest A' },
    ]);
    await harness.sessionStore.appendMessages(sessionB, [
      { role: 'user', content: 'Guest B private text' },
      { role: 'assistant', content: 'Reply to guest B' },
    ]);

    const historyA = historyEnvelopeSchema.parse(
      (await getHistory(cookieA)).json(),
    ).data.messages;
    const historyB = historyEnvelopeSchema.parse(
      (await getHistory(cookieB)).json(),
    ).data.messages;

    expect(historyA).toEqual([
      { role: 'user', text: 'Guest A private text' },
      { role: 'assistant', text: 'Reply to guest A' },
    ]);
    expect(historyB).toEqual([
      { role: 'user', text: 'Guest B private text' },
      { role: 'assistant', text: 'Reply to guest B' },
    ]);
  });
});

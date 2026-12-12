import { z } from 'zod';

/**
 * Browser guest session state. It deliberately contains no session, customer,
 * or restaurant identifier: the cookie is the only identity the client holds.
 * `startedAt` and `lastActivityAt` are present exactly when a session is active.
 */
export const sessionStateDataSchema = z
  .strictObject({
    active: z.boolean(),
    startedAt: z.iso.datetime().nullable(),
    lastActivityAt: z.iso.datetime().nullable(),
  })
  .refine((state) => state.active === (state.startedAt !== null), {
    error: 'an active session must report startedAt',
  })
  .refine((state) => state.active === (state.lastActivityAt !== null), {
    error: 'an active session must report lastActivityAt',
  });
export type SessionStateData = z.infer<typeof sessionStateDataSchema>;

/**
 * Bodies on the session routes may not carry identity or authorization fields.
 * An empty strict object rejects `{ sessionId }`, `{ customerId }`, and other
 * client-supplied selectors instead of silently ignoring them.
 */
export const emptyBodySchema = z.strictObject({});
export type EmptyBody = z.infer<typeof emptyBodySchema>;

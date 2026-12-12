import { z } from 'zod';

/**
 * Opaque browser-guest identifier. It is minted by the API and kept in a signed
 * cookie; it is never an internal session ID or customer ID. The pattern keeps
 * the value URL- and cookie-safe so it can be HMAC signed without escaping.
 */
export const WEB_GUEST_ID_PATTERN = /^guest_[A-Za-z0-9_-]{16,64}$/;

export const webGuestIdSchema = z
  .string()
  .min(22, { error: 'must be an opaque guest identifier' })
  .max(70, { error: 'must be an opaque guest identifier' })
  .regex(WEB_GUEST_ID_PATTERN, {
    error: 'must be an opaque guest identifier',
  });

export type WebGuestId = z.infer<typeof webGuestIdSchema>;

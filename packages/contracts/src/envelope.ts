import { z } from 'zod';

/**
 * Stable HTTP envelope shared by the API and the customer web client.
 *
 * The error `code` is an opaque bounded token. Clients display `message` and
 * must not branch on specific codes for business behavior.
 */
export const apiErrorCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Z][A-Z0-9_]*$/, {
    error: 'must be an uppercase error code such as VALIDATION_ERROR',
  });

export const apiErrorSchema = z.strictObject({
  code: apiErrorCodeSchema,
  message: z.string().trim().min(1).max(300),
  retryable: z.boolean(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

export const apiErrorEnvelopeSchema = z.strictObject({
  ok: z.literal(false),
  error: apiErrorSchema,
});
export type ApiErrorEnvelope = z.infer<typeof apiErrorEnvelopeSchema>;

export type ApiSuccessEnvelope<T> = {
  readonly ok: true;
  readonly data: T;
};

export type ApiEnvelope<T> = ApiSuccessEnvelope<T> | ApiErrorEnvelope;

/** Wraps a data schema in the success envelope and rejects unknown fields. */
export function successEnvelopeSchema<T extends z.ZodType>(dataSchema: T) {
  return z.strictObject({
    ok: z.literal(true),
    data: dataSchema,
  });
}

/** Accepts either a success or an error envelope for a given data schema. */
export function apiEnvelopeSchema<T extends z.ZodType>(dataSchema: T) {
  return z.union([successEnvelopeSchema(dataSchema), apiErrorEnvelopeSchema]);
}

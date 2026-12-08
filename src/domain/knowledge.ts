import { z } from 'zod';

/**
 * Knowledge-management schemas. These are management-plane contracts: the
 * customer-facing agent does not call them yet, but future retrieval tools must
 * receive `restaurantId` from trusted application context, never from a model
 * argument.
 */

export const KNOWLEDGE_DOCUMENT_STATUSES = [
  'DRAFT',
  'PUBLISHED',
  'ARCHIVED',
] as const;

export const knowledgeDocumentStatusSchema = z.enum(KNOWLEDGE_DOCUMENT_STATUSES);
export type KnowledgeDocumentStatus = z.infer<
  typeof knowledgeDocumentStatusSchema
>;

export const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

export const weekdaySchema = z.enum(WEEKDAYS);
export type Weekday = z.infer<typeof weekdaySchema>;

const clockTimeSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, {
    error: 'must be a 24-hour time such as 09:30',
  });

/**
 * A day may have more than one range (for example a lunch and dinner service).
 * Times are local to the restaurant's declared timezone.
 */
export const openingHoursEntrySchema = z.strictObject({
  day: weekdaySchema,
  opens: clockTimeSchema,
  closes: clockTimeSchema,
});
export type OpeningHoursEntry = z.infer<typeof openingHoursEntrySchema>;

export const openingHoursSchema = z
  .array(openingHoursEntrySchema)
  .min(1)
  .max(21)
  .readonly();

const slugSchema = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[a-z0-9][a-z0-9_-]*$/, {
      error: 'must use lowercase letters, digits, underscores, or hyphens',
    });

/** Restaurant IDs are stable, human-readable tenant slugs. */
export const restaurantIdSchema = slugSchema(64);

/** Stable per-restaurant keys for categories and documents. */
export const knowledgeKeySchema = slugSchema(80);

/** Database IDs are opaque; scope checks come from restaurant ownership. */
export const knowledgeRecordIdSchema = z.string().trim().min(1).max(128);

const optionalText = (max: number) =>
  z.string().trim().max(max).nullable().optional();

const titleSchema = z.string().trim().min(1).max(200);
const contentSchema = z.string().trim().min(1).max(50_000);

const MAX_METADATA_KEYS = 50;
const MAX_METADATA_VALUE_LENGTH = 2_000;

/**
 * Metadata is intentionally flat. Future RAG stages can add source, language,
 * or tag conventions without changing the document content contract.
 */
export const knowledgeMetadataSchema = z
  .record(
    z.string().trim().min(1).max(100),
    z.union([
      z.string().max(MAX_METADATA_VALUE_LENGTH),
      z.number().finite(),
      z.boolean(),
      z.null(),
    ]),
  )
  .refine((value) => Object.keys(value).length <= MAX_METADATA_KEYS, {
    error: `must have at most ${MAX_METADATA_KEYS} keys`,
  });

export type KnowledgeMetadata = z.infer<typeof knowledgeMetadataSchema>;

export const restaurantProfileFieldsSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  description: optionalText(500),
  introduction: optionalText(5_000),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(120),
  postalCode: optionalText(32),
  country: optionalText(120),
  phone: optionalText(40),
  email: z.email().max(254).nullable().optional(),
  website: z.url().max(500).nullable().optional(),
  timezone: optionalText(64),
  openingHours: openingHoursSchema.nullable().optional(),
  generalInfo: optionalText(5_000),
});

export type RestaurantProfileFields = z.infer<
  typeof restaurantProfileFieldsSchema
>;

export const createRestaurantInputSchema = z.strictObject({
  id: restaurantIdSchema,
  profile: restaurantProfileFieldsSchema,
});

export type CreateRestaurantInput = z.infer<
  typeof createRestaurantInputSchema
>;

export const updateRestaurantProfileInputSchema =
  restaurantProfileFieldsSchema.partial().refine(
    (value) => Object.keys(value).length > 0,
    { error: 'at least one profile field is required' },
  );

export type UpdateRestaurantProfileInput = z.infer<
  typeof updateRestaurantProfileInputSchema
>;

export const knowledgeCategoryInputSchema = z.strictObject({
  key: knowledgeKeySchema,
  name: z.string().trim().min(1).max(120),
  description: optionalText(500),
});

export type KnowledgeCategoryInput = z.infer<
  typeof knowledgeCategoryInputSchema
>;

export const createKnowledgeDocumentInputSchema = z.strictObject({
  key: knowledgeKeySchema,
  categoryId: knowledgeRecordIdSchema,
  title: titleSchema,
  content: contentSchema,
  description: optionalText(1_000),
  source: optionalText(200),
  metadata: knowledgeMetadataSchema.nullable().optional(),
  status: knowledgeDocumentStatusSchema.optional(),
});

export type CreateKnowledgeDocumentInput = z.infer<
  typeof createKnowledgeDocumentInputSchema
>;

export const updateKnowledgeDocumentInputSchema = z
  .strictObject({
    key: knowledgeKeySchema.optional(),
    categoryId: knowledgeRecordIdSchema.optional(),
    title: titleSchema.optional(),
    content: contentSchema.optional(),
    description: optionalText(1_000),
    source: optionalText(200),
    metadata: knowledgeMetadataSchema.nullable().optional(),
    status: knowledgeDocumentStatusSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    error: 'at least one document field is required',
  });

export type UpdateKnowledgeDocumentInput = z.infer<
  typeof updateKnowledgeDocumentInputSchema
>;

export const MAX_KNOWLEDGE_DOCUMENT_LIMIT = 100;
export const DEFAULT_KNOWLEDGE_DOCUMENT_LIMIT = 50;

export const listKnowledgeDocumentsOptionsSchema = z.strictObject({
  categoryId: knowledgeRecordIdSchema.optional(),
  status: knowledgeDocumentStatusSchema.optional(),
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_KNOWLEDGE_DOCUMENT_LIMIT)
    .optional(),
  offset: z.number().int().min(0).max(1_000_000).optional(),
});

export type ListKnowledgeDocumentsOptions = z.infer<
  typeof listKnowledgeDocumentsOptionsSchema
>;

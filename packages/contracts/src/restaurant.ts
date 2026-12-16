import { z } from 'zod';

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

export const openingHoursEntrySchema = z.strictObject({
  day: weekdaySchema,
  opens: clockTimeSchema,
  closes: clockTimeSchema,
});
export type OpeningHoursEntry = z.infer<typeof openingHoursEntrySchema>;

export const restaurantIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9_-]*$/, {
    error: 'must use lowercase letters, digits, underscores, or hyphens',
  });

const optionalText = (max: number) => z.string().trim().max(max).nullable();

/**
 * Public restaurant projection. `id` is the restaurant slug, never the internal
 * profile row ID or any persistence metadata.
 */
export const restaurantDataSchema = z.strictObject({
  id: restaurantIdSchema,
  name: z.string().trim().min(1).max(120),
  description: optionalText(500),
  introduction: optionalText(5_000),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(120),
  postalCode: optionalText(32),
  country: optionalText(120),
  phone: optionalText(40),
  email: z.email().max(254).nullable(),
  // Only web links are rendered as anchors, so non-HTTP schemes are rejected at
  // the contract boundary instead of relying on each client to filter them.
  website: z.url({ protocol: /^https?$/ }).max(500).nullable(),
  timezone: optionalText(64),
  openingHours: z
    .array(openingHoursEntrySchema)
    .min(1)
    .max(21)
    .readonly()
    .nullable(),
  generalInfo: optionalText(5_000),
});
export type RestaurantData = z.infer<typeof restaurantDataSchema>;

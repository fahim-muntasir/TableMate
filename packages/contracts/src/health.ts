import { z } from 'zod';

export const healthDataSchema = z.strictObject({
  status: z.literal('ok'),
  service: z.literal('tablemate-api'),
});
export type HealthData = z.infer<typeof healthDataSchema>;

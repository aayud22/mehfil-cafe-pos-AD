import { z } from 'zod';

export const customerUpdateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(60, 'Name must be 60 characters or less'),
  notes: z.string().trim().max(200, 'Notes must be 200 characters or less').optional().nullable(),
});

export const pointsAdjustSchema = z.object({
  customer_id: z.string().uuid('Invalid customer'),
  points: z.coerce
    .number()
    .int('Whole points only')
    .refine((v) => v !== 0, 'Points must not be 0')
    .refine((v) => Math.abs(v) <= 100000, 'Too many points'),
  note: z.string().trim().min(1, 'A reason is required').max(120),
});

export type CustomerUpdateInput = z.infer<typeof customerUpdateSchema>;
export type PointsAdjustInput = z.infer<typeof pointsAdjustSchema>;

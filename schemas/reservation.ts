import { z } from 'zod';

export const reservationSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  customer_name: z.string().trim().min(1, 'Name is required').max(60),
  phone: z
    .string()
    .trim()
    .refine((v) => v === '' || v.replace(/\D/g, '').slice(-10).length === 10, 'Enter a 10 digit phone number')
    .optional()
    .nullable(),
  party_size: z.coerce.number().int().min(1, 'At least 1 guest').max(50),
  reserved_for: z.string().min(1, 'Pick a date and time'),
  duration_min: z.coerce.number().int().min(15).max(480).default(90),
  table_id: z.string().uuid().nullable().optional().or(z.literal('')),
  notes: z.string().trim().max(200).optional().nullable(),
});

export type ReservationInput = z.infer<typeof reservationSchema>;

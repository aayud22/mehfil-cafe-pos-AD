import { z } from 'zod';

export const REFUND_REASONS = ['Wrong item served', 'Quality complaint', 'Item not available', 'Billing mistake', 'Other'] as const;

export const refundSchema = z.object({
  bill_id: z.string().uuid('Invalid bill'),
  amount: z.coerce
    .number()
    .positive('Refund amount must be greater than 0')
    .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, 'At most 2 decimals'),
  mode: z.enum(['cash', 'upi', 'card']),
  reason: z.string().trim().min(1, 'A reason is required').max(200),
});

export type RefundInput = z.infer<typeof refundSchema>;

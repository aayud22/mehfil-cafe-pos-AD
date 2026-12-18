import { z } from 'zod';

const money = z.coerce
  .number({ invalid_type_error: 'Enter an amount' })
  .min(0, 'Amount cannot be negative')
  .max(10000000, 'Amount is too large')
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, 'At most 2 decimals');

export const openShiftSchema = z.object({
  opening_cash: money,
  note: z.string().trim().max(200).optional(),
});

export const cashMovementSchema = z.object({
  kind: z.enum(['in', 'out']),
  amount: money.refine((v) => v > 0, 'Amount must be more than zero'),
  reason: z.string().trim().min(1, 'Please write a reason').max(200),
});

export const closeShiftSchema = z.object({
  counted_cash: money,
  note: z.string().trim().max(200).optional(),
});

export type OpenShiftInput = z.infer<typeof openShiftSchema>;
export type CashMovementInput = z.infer<typeof cashMovementSchema>;
export type CloseShiftInput = z.infer<typeof closeShiftSchema>;

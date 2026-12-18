'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

const cashbackSchema = z.object({
  percent: z.coerce.number().min(0, 'Cashback cannot be negative').max(50, 'Cashback can be at most 50%'),
  min_bill: z.coerce.number().min(0, 'Minimum bill cannot be negative'),
});

const stampCardSchema = z.object({
  name: z.string().trim().min(1, 'Give the card a name').max(40),
  category_ids: z.array(z.string().uuid()).min(1, 'Pick at least one category'),
  stamps_needed: z.coerce.number().int().min(2, 'At least 2 stamps').max(20, 'At most 20 stamps'),
  max_reward_value: z.coerce.number().positive().nullable().optional(),
  is_active: z.boolean().default(true),
});

export type StampCardInput = z.input<typeof stampCardSchema>;

export async function saveCashbackSettingsAction(percent: number, minBill: number) {
  const parsed = cashbackSchema.safeParse({ percent, min_bill: minBill });
  if (!parsed.success) return { error: parsed.error.errors[0]?.message || 'Invalid cashback' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_cashback_settings', {
    p_percent: parsed.data.percent,
    p_min_bill: parsed.data.min_bill,
  });
  if (error) return { error: error.message };
  revalidatePath('/manager/rewards');
  return { success: true };
}

export async function saveStampCardAction(id: string | null, input: StampCardInput) {
  const parsed = stampCardSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message || 'Invalid stamp card' };
  const row = { ...parsed.data, max_reward_value: parsed.data.max_reward_value ?? null };
  const supabase = await createClient();
  const { error } = id
    ? await supabase.from('stamp_cards').update(row).eq('id', id)
    : await supabase.from('stamp_cards').insert(row);
  if (error) return { error: error.message };
  revalidatePath('/manager/rewards');
  return { success: true };
}

'use server';

import { createClient } from '@/lib/supabase/server';
import {
  openShiftSchema,
  cashMovementSchema,
  closeShiftSchema,
  OpenShiftInput,
  CashMovementInput,
  CloseShiftInput,
} from '@/schemas/cash-drawer';
import { revalidatePath } from 'next/cache';

export async function openShiftAction(input: OpenShiftInput) {
  const parsed = openShiftSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message || 'Invalid input' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('open_cash_shift', {
    p_opening_cash: parsed.data.opening_cash,
    p_note: parsed.data.note || null,
  });
  if (error) return { error: error.message };
  revalidatePath('/drawer');
  return { success: true };
}

export async function addCashMovementAction(input: CashMovementInput) {
  const parsed = cashMovementSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message || 'Invalid input' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('add_cash_movement', {
    p_kind: parsed.data.kind,
    p_amount: parsed.data.amount,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: error.message };
  revalidatePath('/drawer');
  return { success: true };
}

export async function closeShiftAction(input: CloseShiftInput) {
  const parsed = closeShiftSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message || 'Invalid input' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('close_cash_shift', {
    p_counted_cash: parsed.data.counted_cash,
    p_note: parsed.data.note || null,
  });
  if (error) return { error: error.message };
  revalidatePath('/drawer');
  return { success: true, result: data as { expected_cash: number; counted_cash: number; difference: number } };
}

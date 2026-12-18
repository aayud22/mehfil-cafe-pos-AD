'use server';

import { createClient } from '@/lib/supabase/server';
import { refundSchema, RefundInput } from '@/schemas/refund';
import { revalidatePath } from 'next/cache';

export async function refundBillAction(input: RefundInput) {
  const parsed = refundSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message || 'Invalid refund' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('refund_bill', {
    p_bill_id: parsed.data.bill_id,
    p_amount: parsed.data.amount,
    p_mode: parsed.data.mode,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: error.message };

  revalidatePath(`/cashier/receipt/${parsed.data.bill_id}`);
  revalidatePath('/owner');
  revalidatePath('/owner/reports');
  revalidatePath('/history');
  return { success: true };
}

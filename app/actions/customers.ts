'use server';

import { createClient } from '@/lib/supabase/server';
import { customerUpdateSchema, CustomerUpdateInput, pointsAdjustSchema, PointsAdjustInput } from '@/schemas/customer';
import { revalidatePath } from 'next/cache';

export async function updateCustomerAction(id: string, input: CustomerUpdateInput) {
  const parsed = customerUpdateSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message || 'Invalid customer details' };

  const supabase = await createClient();
  const { error } = await supabase
    .from('customers')
    .update({
      name: parsed.data.name,
      notes: parsed.data.notes || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (error) return { error: error.message };

  revalidatePath('/manager/customers');
  return { success: true };
}

export async function adjustCustomerPointsAction(input: PointsAdjustInput) {
  const parsed = pointsAdjustSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message || 'Invalid adjustment' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('adjust_customer_points', {
    p_customer_id: parsed.data.customer_id,
    p_points: parsed.data.points,
    p_note: parsed.data.note,
  });
  if (error) {
    const msg = error.message.includes('customers_points_check')
      ? 'Points balance cannot go below 0'
      : error.message;
    return { error: msg };
  }

  revalidatePath('/manager/customers');
  return { success: true };
}

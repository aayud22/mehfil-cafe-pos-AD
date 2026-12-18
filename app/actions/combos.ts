'use server';

import { createClient } from '@/lib/supabase/server';
import { comboItemsSchema, ComboLineInput } from '@/schemas/coupon';
import { revalidatePath } from 'next/cache';

export async function setComboItemsAction(comboId: string, items: ComboLineInput[]) {
  const parsed = comboItemsSchema.safeParse({ combo_id: comboId, items });
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message || 'Invalid combo' };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_combo_items', {
    p_combo_id: parsed.data.combo_id,
    p_items: parsed.data.items,
  });
  if (error) return { error: error.message };

  revalidatePath('/manager/menu');
  revalidatePath('/kitchen');
  return { success: true };
}

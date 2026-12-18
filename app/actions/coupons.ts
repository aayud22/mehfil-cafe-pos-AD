'use server';

import { createClient } from '@/lib/supabase/server';
import { couponSchema, CouponInput } from '@/schemas/coupon';
import { revalidatePath } from 'next/cache';

function clean(input: CouponInput) {
  const parsed = couponSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message || 'Invalid coupon' } as const;
  const d = parsed.data;
  return {
    data: {
      code: d.code,
      description: d.description || null,
      discount_type: d.discount_type,
      discount_value: d.discount_value,
      min_bill: d.min_bill ?? 0,
      max_discount: d.discount_type === 'percent' ? d.max_discount ?? null : null,
      valid_from: d.valid_from || null,
      valid_to: d.valid_to || null,
      usage_limit: d.usage_limit ?? null,
      is_active: d.is_active,
    },
  } as const;
}

function friendly(message: string) {
  if (message.includes('coupons_code_key') || message.includes('duplicate key')) {
    return 'A coupon with this code already exists.';
  }
  return message;
}

export async function createCouponAction(input: CouponInput) {
  const c = clean(input);
  if ('error' in c) return { error: c.error };
  const supabase = await createClient();
  const { error } = await supabase.from('coupons').insert(c.data);
  if (error) return { error: friendly(error.message) };
  revalidatePath('/manager/coupons');
  return { success: true };
}

export async function updateCouponAction(id: string, input: CouponInput) {
  const c = clean(input);
  if ('error' in c) return { error: c.error };
  const supabase = await createClient();
  const { error } = await supabase.from('coupons').update(c.data).eq('id', id);
  if (error) return { error: friendly(error.message) };
  revalidatePath('/manager/coupons');
  return { success: true };
}

export async function setCouponActiveAction(id: string, isActive: boolean) {
  const supabase = await createClient();
  const { error } = await supabase.from('coupons').update({ is_active: isActive }).eq('id', id);
  if (error) return { error: error.message };
  revalidatePath('/manager/coupons');
  return { success: true };
}

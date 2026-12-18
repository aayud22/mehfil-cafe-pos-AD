'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';

const ID = /^[0-9a-f-]{36}$/i;

export async function acceptQrRequestAction(requestId: string) {
  if (!ID.test(requestId)) return { error: 'Invalid request' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('accept_qr_request', { p_request_id: requestId });
  if (error) return { error: error.message };
  revalidatePath('/waiter');
  revalidatePath('/kitchen');
  revalidatePath('/cashier');
  return { success: true, orderId: String(data) };
}

export async function rejectQrRequestAction(requestId: string, reason: string) {
  if (!ID.test(requestId)) return { error: 'Invalid request' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('reject_qr_request', {
    p_request_id: requestId,
    p_reason: reason.slice(0, 120),
  });
  if (error) return { error: error.message };
  return { success: true };
}

export async function setQrOrderingAction(enabled: boolean) {
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_qr_ordering', { p_enabled: enabled });
  if (error) return { error: error.message };
  revalidatePath('/manager/tables');
  return { success: true };
}

export async function regenerateTableQrAction(tableId: string) {
  if (!ID.test(tableId)) return { error: 'Invalid table' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('regenerate_table_qr', { p_table_id: tableId });
  if (error) return { error: error.message };
  revalidatePath('/manager/tables');
  return { success: true, token: String(data) };
}

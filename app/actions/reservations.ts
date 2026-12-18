'use server';

import { createClient } from '@/lib/supabase/server';
import { reservationSchema, ReservationInput } from '@/schemas/reservation';
import { ReservationStatus } from '@/types/database';
import { revalidatePath } from 'next/cache';

export async function saveReservationAction(input: ReservationInput) {
  const parsed = reservationSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message || 'Invalid reservation' };

  const when = new Date(parsed.data.reserved_for);
  if (Number.isNaN(when.getTime())) return { error: 'Invalid date and time' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('save_reservation', {
    p_id: parsed.data.id || null,
    p_customer_name: parsed.data.customer_name,
    p_phone: parsed.data.phone || null,
    p_party_size: parsed.data.party_size,
    p_reserved_for: when.toISOString(),
    p_duration_min: parsed.data.duration_min,
    p_table_id: parsed.data.table_id || null,
    p_notes: parsed.data.notes || null,
  });
  if (error) return { error: error.message };

  revalidatePath('/reservations');
  revalidatePath('/waiter');
  return { success: true, id: String(data) };
}

export async function setReservationStatusAction(id: string, status: ReservationStatus) {
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_reservation_status', { p_id: id, p_status: status });
  if (error) return { error: error.message };
  revalidatePath('/reservations');
  revalidatePath('/waiter');
  return { success: true };
}

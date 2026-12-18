'use server';

import { createClient } from '@/lib/supabase/server';
import { timeSlotSchema, TimeSlotInput } from '@/schemas/time-slot';
import { revalidatePath } from 'next/cache';

function toRow(input: TimeSlotInput) {
  const parsed = timeSlotSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message || 'Invalid time slot' } as const;
  const d = parsed.data;
  return {
    row: {
      name: d.name,
      kind: d.kind,
      start_time: d.start_time,
      end_time: d.end_time,
      days: d.days,
      category_ids: d.category_ids,
      discount_percent: d.kind === 'happy_hour' ? d.discount_percent : 0,
      is_active: d.is_active,
    },
  } as const;
}

function done() {
  revalidatePath('/manager/menu-timings');
  revalidatePath('/waiter');
}

export async function saveTimeSlotAction(id: string | null, input: TimeSlotInput) {
  const r = toRow(input);
  if ('error' in r) return { error: r.error };
  const supabase = await createClient();
  const { error } = id
    ? await supabase.from('menu_time_slots').update(r.row).eq('id', id)
    : await supabase.from('menu_time_slots').insert(r.row);
  if (error) return { error: error.message };
  done();
  return { success: true };
}

export async function deleteTimeSlotAction(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from('menu_time_slots').delete().eq('id', id);
  if (error) return { error: error.message };
  done();
  return { success: true };
}

export async function setTimeSlotActiveAction(id: string, isActive: boolean) {
  const supabase = await createClient();
  const { error } = await supabase.from('menu_time_slots').update({ is_active: isActive }).eq('id', id);
  if (error) return { error: error.message };
  done();
  return { success: true };
}

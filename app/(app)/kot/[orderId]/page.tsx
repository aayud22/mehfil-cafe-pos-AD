import { requireRole } from '@/lib/auth/require-role';
import { createClient } from '@/lib/supabase/server';
import { formatDateTime } from '@/lib/format';
import { getOrderDisplayLabel } from '@/lib/order-label';
import { Card } from '@/components/ui/card';
import { AlertCircle } from 'lucide-react';
import KotPrintControls from './KotPrintControls';
import { COMBO_SELECT, ComboRow, comboContentsMap } from '@/lib/combo';

interface PageProps {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ auto?: string; station?: string }>;
}

/** Kitchen Order Ticket: no prices, big quantities, notes and add-ons, sized for 80mm thermal paper. */
export default async function KotPage({ params, searchParams }: PageProps) {
  await requireRole(['kitchen', 'waiter', 'cashier', 'owner', 'manager']);
  const { orderId } = await params;
  const { auto, station: stationParam } = await searchParams;
  const station = stationParam === 'kitchen' || stationParam === 'barista' ? stationParam : null;
  const supabase = await createClient();

  const { data: order } = await supabase
    .from('orders')
    .select(
      `id, status, order_type, token_number, customer_name, note, created_at, kot_print_count,
       table:cafe_tables(label),
       waiter:profiles(full_name),
       order_items(id, quantity, note, modifiers, voided_at, station, menu_item_id, menu_item:menu_items(name))`
    )
    .eq('id', orderId)
    .single();

  const { data: comboRows } = await supabase.from('menu_item_combo_items').select(COMBO_SELECT);
  const combos = comboContentsMap((comboRows as unknown as ComboRow[]) || []);

  if (!order) {
    return (
      <Card className="mx-auto max-w-sm p-6 text-center">
        <AlertCircle className="mx-auto h-8 w-8 text-destructive" />
        <p className="mt-2 text-sm font-semibold">Order not found</p>
      </Card>
    );
  }

  const o: any = order;
  const items = (o.order_items || []).filter(
    (i: any) => !i.voided_at && (!station || (i.station || 'kitchen') === station)
  );
  const waiter = Array.isArray(o.waiter) ? o.waiter[0] : o.waiter;
  const totalQty = items.reduce((s: number, i: any) => s + Number(i.quantity), 0);

  return (
    <div className="mx-auto max-w-sm space-y-4">
      <style>{'@page { size: 80mm auto; margin: 3mm; }'}</style>

      <KotPrintControls orderId={o.id} auto={auto === '1'} alreadyPrinted={Number(o.kot_print_count || 0)} />

      <div
        id="kot"
        className="rounded-xl border border-border bg-white p-4 font-mono text-black shadow-sm print:w-[74mm] print:rounded-none print:border-0 print:p-0 print:shadow-none"
      >
        <div className="border-b-2 border-dashed border-black pb-2 text-center">
          <p className="text-xs font-bold tracking-[0.3em]">
            {station === 'barista' ? 'BARISTA ORDER' : 'KITCHEN ORDER'}
          </p>
          <p className="mt-1 text-2xl font-black">{getOrderDisplayLabel(o)}</p>
          {o.order_type && o.order_type !== 'dine_in' && (
            <p className="text-sm font-bold uppercase">{o.order_type === 'takeaway' ? 'Takeaway / Parcel' : 'Delivery'}</p>
          )}
          <p data-kot-reprint className={`mt-1 text-sm font-black ${Number(o.kot_print_count || 0) > 0 ? '' : 'hidden'}`}>
            *** REPRINT ***
          </p>
        </div>

        <div className="space-y-0.5 border-b border-dashed border-black py-2 text-[11px]">
          <div className="flex justify-between">
            <span>Time</span>
            <span>{formatDateTime(o.created_at)}</span>
          </div>
          {waiter?.full_name && (
            <div className="flex justify-between">
              <span>By</span>
              <span>{waiter.full_name}</span>
            </div>
          )}
          {o.customer_name && (
            <div className="flex justify-between">
              <span>Customer</span>
              <span>{o.customer_name}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Order</span>
            <span>#{String(o.id).slice(0, 8).toUpperCase()}</span>
          </div>
        </div>

        <ul className="divide-y divide-dashed divide-black/40 py-1">
          {items.map((i: any) => {
            const menu = Array.isArray(i.menu_item) ? i.menu_item[0] : i.menu_item;
            const mods = Array.isArray(i.modifiers) ? i.modifiers : [];
            return (
              <li key={i.id} className="flex gap-2 py-1.5">
                <span className="w-8 shrink-0 text-lg font-black">{i.quantity}x</span>
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold leading-tight">{menu?.name || 'Item'}</p>
                  {combos[i.menu_item_id] && <p className="text-xs font-bold">= {combos[i.menu_item_id]}</p>}
                  {mods.length > 0 && (
                    <p className="text-xs">+ {mods.map((m: any) => m.option).join(', ')}</p>
                  )}
                  {i.note && <p className="text-xs font-bold">** {i.note}</p>}
                </div>
              </li>
            );
          })}
        </ul>

        {o.note && (
          <div className="border-t border-dashed border-black py-2 text-sm font-bold">NOTE: {o.note}</div>
        )}

        <div className="border-t-2 border-dashed border-black pt-2 text-center text-xs font-bold">
          {items.length} item line{items.length === 1 ? '' : 's'} · {totalQty} qty
        </div>
      </div>
    </div>
  );
}

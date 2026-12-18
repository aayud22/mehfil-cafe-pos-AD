'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { MenuItem, QrOrderRequest } from '@/types/database';
import { acceptQrRequestAction, rejectQrRequestAction } from '@/app/actions/qr';
import { formatMoney, formatTime } from '@/lib/format';
import { playNewTicketBeep } from '@/lib/audio';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Check, Loader2, QrCode, X } from 'lucide-react';
import { toast } from 'sonner';

// Orders customers placed by scanning the table QR. Staff accept (goes to kitchen) or reject.
export function QrOrderRequests() {
  const supabase = useMemo(() => createClient(), []);
  const [requests, setRequests] = useState<QrOrderRequest[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [options, setOptions] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const seenIds = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('qr_order_requests')
      .select('*, table:cafe_tables(label)')
      .eq('status', 'pending')
      .order('created_at', { ascending: true });
    const next = (data as QrOrderRequest[]) || [];
    // Beep when a new request arrives after the first load
    if (seenIds.current && next.some((r) => !seenIds.current?.has(r.id))) {
      playNewTicketBeep();
    }
    seenIds.current = new Set(next.map((r) => r.id));
    setRequests(next);
  }, [supabase]);

  useEffect(() => {
    load();
    (async () => {
      const [itemsRes, optRes] = await Promise.all([
        supabase.from('menu_items').select('id, name'),
        supabase.from('modifier_options').select('id, name'),
      ]);
      setNames(Object.fromEntries(((itemsRes.data as Pick<MenuItem, 'id' | 'name'>[]) || []).map((m) => [m.id, m.name])));
      setOptions(Object.fromEntries(((optRes.data as { id: string; name: string }[]) || []).map((o) => [o.id, o.name])));
    })();
    const channel = supabase
      .channel('qr-order-requests')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'qr_order_requests' }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, load]);

  const accept = async (r: QrOrderRequest) => {
    setBusyId(r.id);
    const res = await acceptQrRequestAction(r.id);
    setBusyId(null);
    if (res?.error) {
      toast.error('Could not accept', { description: res.error });
      return;
    }
    toast.success(`Table ${r.table?.label} order sent to Kitchen`);
    load();
  };

  const reject = async (r: QrOrderRequest) => {
    setBusyId(r.id);
    const res = await rejectQrRequestAction(r.id, 'Please ask a waiter to help with your order');
    setBusyId(null);
    if (res?.error) {
      toast.error('Could not reject', { description: res.error });
      return;
    }
    load();
  };

  if (requests.length === 0) return null;

  return (
    <div className="space-y-3">
      <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
        <QrCode className="h-4 w-4 text-primary" />
        QR orders waiting ({requests.length})
      </h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {requests.map((r) => (
          <Card key={r.id} className="space-y-3 border-primary/60 bg-primary/5 p-4">
            <div className="flex items-center justify-between">
              <span className="text-lg font-black text-primary">Table {r.table?.label}</span>
              <Badge variant="outline" className="text-[10px]">
                {formatTime(r.created_at)}
              </Badge>
            </div>
            {r.customer_name && <p className="text-xs font-semibold">Customer: {r.customer_name}</p>}
            <ul className="space-y-1 text-xs">
              {r.items.map((i, idx) => (
                <li key={idx}>
                  <span className="font-bold">{i.quantity}x</span> {names[i.menu_item_id] || 'Item'}
                  {i.modifier_option_ids?.length > 0 && (
                    <span className="text-muted-foreground"> ({i.modifier_option_ids.map((o) => options[o] || '?').join(', ')})</span>
                  )}
                  {i.note && <span className="text-amber-300"> · {i.note}</span>}
                </li>
              ))}
            </ul>
            {r.note && (
              <p className="rounded-md border border-amber-500/50 bg-amber-500/10 px-2 py-1 text-xs font-semibold text-amber-200">
                Note: {r.note}
              </p>
            )}
            <div className="flex items-center justify-between border-t border-border pt-3">
              <span className="text-sm font-black">{formatMoney(r.estimated_total)}</span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyId === r.id}
                  onClick={() => reject(r)}
                  className="h-9 gap-1 text-xs text-destructive"
                >
                  <X className="h-3.5 w-3.5" /> Reject
                </Button>
                <Button
                  size="sm"
                  disabled={busyId === r.id}
                  onClick={() => accept(r)}
                  className="h-9 gap-1 text-xs font-bold"
                >
                  {busyId === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  Accept
                </Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { ExpiringBatch } from '@/types/database';
import { writeOffBatchAction } from '@/app/actions/inventory';
import { formatDate, formatMoney } from '@/lib/format';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { CalendarX2, Trash2 } from 'lucide-react';

const fmtQty = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(n);
const WINDOWS = [3, 7, 15, 30];

function daysLabel(days: number) {
  if (days < 0) return `Expired ${-days} day${days === -1 ? '' : 's'} ago`;
  if (days === 0) return 'Expires today';
  if (days === 1) return 'Expires tomorrow';
  return `${days} days left`;
}

/** Stock batches (from restocks with an expiry date) that are expired or expiring soon. */
export function ExpiringStockCard({ refreshKey, onChanged }: { refreshKey?: unknown; onChanged?: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [days, setDays] = useState(7);
  const [rows, setRows] = useState<ExpiringBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase.rpc('get_expiring_stock', { p_days: days });
      if (cancelled) return;
      if (error) toast.error('Could not load expiring stock', { description: error.message });
      setRows(((data as ExpiringBatch[]) || []).map((r) => ({ ...r, remaining: Number(r.remaining), value: Number(r.value) })));
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, days, refreshKey, reload]);

  const expired = rows.filter((r) => r.days_left < 0);
  const expiredValue = expired.reduce((s, r) => s + r.value, 0);

  const writeOff = async (row: ExpiringBatch) => {
    setBusyId(row.batch_id);
    const res = await writeOffBatchAction(row.batch_id);
    setBusyId(null);
    if (res.error) {
      toast.error('Write-off failed', { description: res.error });
      return;
    }
    toast.success(`Wrote off ${fmtQty(res.quantity ?? 0)} ${row.unit} of ${row.item_name}`);
    setReload((n) => n + 1);
    onChanged?.();
  };

  return (
    <Card className="border-border bg-card/60">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarX2 className="h-4 w-4 text-rose-400" /> Expiring Stock
            </CardTitle>
            <CardDescription className="text-xs">
              Batches that are expired or expire soon. Add an expiry date when you restock to track it. Stock is used
              oldest first, so the quantity left is an estimate.
            </CardDescription>
          </div>
          <div className="flex gap-1">
            {WINDOWS.map((w) => (
              <Button
                key={w}
                size="sm"
                variant={days === w ? 'default' : 'outline'}
                className="h-7 px-2 text-xs"
                onClick={() => setDays(w)}
              >
                {w}d
              </Button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-xs text-muted-foreground">Loading...</p>
        ) : rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nothing expires in the next {days} days.</p>
        ) : (
          <div className="space-y-3">
            {expired.length > 0 && (
              <p className="text-xs text-rose-400 font-semibold">
                {expired.length} expired batch{expired.length === 1 ? '' : 'es'} worth about {formatMoney(expiredValue)}.
                Write them off so stock stays correct.
              </p>
            )}
            <ul className="divide-y divide-border">
              {rows.map((r) => (
                <li key={r.batch_id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{r.item_name}</p>
                    <p className="text-xs text-muted-foreground">
                      About {fmtQty(r.remaining)} {r.unit} left (of {fmtQty(Number(r.received_qty))}) · Expiry{' '}
                      {formatDate(r.expiry_date)} · {formatMoney(r.value)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant="outline"
                      className={
                        r.days_left < 0
                          ? 'bg-destructive/15 text-destructive border-destructive/30'
                          : r.days_left <= 2
                          ? 'bg-amber-500/15 text-amber-500 border-amber-500/30'
                          : 'text-muted-foreground'
                      }
                    >
                      {daysLabel(r.days_left)}
                    </Badge>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs gap-1 text-destructive"
                          disabled={busyId === r.batch_id}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Write off
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Write off {r.item_name}?</AlertDialogTitle>
                          <AlertDialogDescription>
                            About {fmtQty(r.remaining)} {r.unit} will be removed from stock and saved as waste.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => writeOff(r)}
                            className="bg-destructive hover:bg-destructive/90 text-destructive-foreground font-bold"
                          >
                            Write off
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

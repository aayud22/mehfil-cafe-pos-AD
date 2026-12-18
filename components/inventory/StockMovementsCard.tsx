'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { InventoryLog } from '@/types/database';
import { formatDateTime } from '@/lib/format';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { History } from 'lucide-react';

const TYPE_LABEL: Record<InventoryLog['type'], string> = {
  restock: 'Restock',
  usage: 'Used',
  waste: 'Waste',
  adjustment: 'Returned',
};

const fmtQty = (n: number) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(n);

/** Latest stock movements: restocks plus automatic recipe usage from orders. */
export function StockMovementsCard({ refreshKey }: { refreshKey?: unknown }) {
  const supabase = useMemo(() => createClient(), []);
  const [logs, setLogs] = useState<InventoryLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('inventory_logs')
        .select('*, item:inventory_items(id, name, unit)')
        .order('created_at', { ascending: false })
        .limit(30);
      if (cancelled) return;
      setLogs((data as InventoryLog[]) || []);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, refreshKey]);

  return (
    <Card className="border-border bg-card/60">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="h-4 w-4 text-primary" /> Recent Stock Movements
        </CardTitle>
        <CardDescription className="text-xs">
          Restocks, waste, and stock used automatically by orders (set recipes on the Menu page).
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-xs text-muted-foreground">Loading...</p>
        ) : logs.length === 0 ? (
          <p className="text-xs text-muted-foreground">No stock movements yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {logs.map((log) => {
              const isOut = log.type === 'usage' || log.type === 'waste';
              return (
                <li key={log.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">
                      {log.item?.name || 'Deleted item'}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {formatDateTime(log.created_at)}
                      {log.notes ? ` · ${log.notes}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge variant={isOut ? 'secondary' : 'success'} className="text-[10px]">
                      {TYPE_LABEL[log.type]}
                    </Badge>
                    <span className={`font-semibold ${isOut ? 'text-destructive' : 'text-emerald-600'}`}>
                      {isOut ? '-' : '+'}
                      {fmtQty(Number(log.quantity))} {log.item?.unit || ''}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

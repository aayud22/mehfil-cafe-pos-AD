'use client';

import { useQuery } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { KitchenPerformanceReport } from '@/types/database';
import { formatDateTime } from '@/lib/format';
import { getOrderDisplayLabel } from '@/lib/order-label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ChefHat, Loader2, Timer } from 'lucide-react';

export const KITCHEN_TARGET_MINUTES = 15;

const fmtMin = (n: number | null | undefined) => (n == null ? '—' : `${Number(n).toFixed(1)} min`);

const hourLabel = (h: number) => {
  const suffix = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${suffix}`;
};

/** Kitchen speed for one month: average wait/cook/total time, busiest-hour speed, slowest orders. */
export function KitchenPerformanceCard({ month }: { month: string }) {
  const supabase = createClient();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['kitchen_performance', month],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_kitchen_performance', {
        p_month: month,
        p_target_minutes: KITCHEN_TARGET_MINUTES,
      });
      if (error) throw error;
      return data as KitchenPerformanceReport;
    },
    staleTime: 60 * 1000,
  });

  const maxHourAvg = Math.max(1, ...(data?.by_hour || []).map((h) => Number(h.avg_total_min)));

  return (
    <Card className="border-border bg-card/60">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <ChefHat className="h-4 w-4 text-amber-500" /> Kitchen Preparation Time
        </CardTitle>
        <CardDescription className="text-xs">
          Time from order placed to food ready. Target: {KITCHEN_TARGET_MINUTES} min. Only orders the
          kitchen marked ready are counted.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {isLoading ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading kitchen timings...
          </div>
        ) : isError ? (
          <p className="text-xs text-destructive">
            Could not load kitchen timings: {(error as Error)?.message}. Has migration 00014 been run?
          </p>
        ) : !data || data.orders_timed === 0 ? (
          <p className="text-xs text-muted-foreground">
            No timed orders this month yet. Timings start from when migration 00014 is run.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                { label: 'Avg total (order to ready)', value: fmtMin(data.avg_total_min), strong: true },
                { label: 'Avg wait before cooking', value: fmtMin(data.avg_wait_min) },
                { label: 'Avg cooking time', value: fmtMin(data.avg_cook_min) },
                {
                  label: `Ready within ${data.target_minutes} min`,
                  value: data.within_target_pct == null ? '—' : `${data.within_target_pct}%`,
                },
              ].map((s) => (
                <div key={s.label} className="rounded-xl border border-border bg-background/40 p-3">
                  <p className="text-[11px] text-muted-foreground">{s.label}</p>
                  <p className={`mt-1 text-lg font-extrabold ${s.strong ? 'text-primary' : 'text-foreground'}`}>
                    {s.value}
                  </p>
                </div>
              ))}
            </div>

            <p className="text-[11px] text-muted-foreground">
              {data.orders_timed} orders timed · 9 out of 10 orders were ready within{' '}
              {fmtMin(data.p90_total_min)} · Avg ready to served: {fmtMin(data.avg_serve_min)}
            </p>

            {data.by_hour.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Speed by hour of day
                </p>
                <div className="space-y-1.5">
                  {data.by_hour.map((h) => {
                    const slow = Number(h.avg_total_min) > data.target_minutes;
                    return (
                      <div key={h.hour} className="flex items-center gap-2 text-xs">
                        <span className="w-12 shrink-0 text-muted-foreground">{hourLabel(h.hour)}</span>
                        <div className="h-2.5 flex-1 rounded-full bg-muted/40">
                          <div
                            className={`h-2.5 rounded-full ${slow ? 'bg-destructive/80' : 'bg-emerald-500/80'}`}
                            style={{ width: `${(Number(h.avg_total_min) / maxHourAvg) * 100}%` }}
                          />
                        </div>
                        <span className={`w-16 shrink-0 text-right font-semibold ${slow ? 'text-destructive' : ''}`}>
                          {fmtMin(h.avg_total_min)}
                        </span>
                        <span className="w-14 shrink-0 text-right text-muted-foreground">{h.orders} orders</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {data.slowest.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Slowest orders
                </p>
                <ul className="divide-y divide-border">
                  {data.slowest.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium">
                          {getOrderDisplayLabel({
                            order_type: o.order_type,
                            token_number: o.token_number,
                            table: { label: o.table_label },
                          })}{' '}
                          <span className="font-normal text-muted-foreground">· {formatDateTime(o.created_at)}</span>
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground">{o.items}</p>
                      </div>
                      <Badge variant={Number(o.total_min) > data.target_minutes ? 'destructive' : 'secondary'} className="shrink-0 gap-1">
                        <Timer className="h-3 w-3" /> {fmtMin(o.total_min)}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

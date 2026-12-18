'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { SlowMovingMenuItem, SlowMovingReport } from '@/types/database';
import { formatDate, formatMoney } from '@/lib/format';
import { downloadCsv } from '@/lib/csv';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Download, Loader2, Package, Snail } from 'lucide-react';

const PERIODS = [7, 15, 30, 60, 90];

const STATUS_META: Record<SlowMovingMenuItem['status'], { label: string; className: string }> = {
  never: { label: 'Never sold', className: 'bg-destructive/15 text-destructive border-destructive/30' },
  not_in_period: { label: 'No sale in period', className: 'bg-amber-500/15 text-amber-500 border-amber-500/30' },
  slow: { label: 'Slow', className: 'bg-sky-500/15 text-sky-400 border-sky-500/30' },
};

const fmtQty = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(n);

function sinceLabel(days: number | null, never: string) {
  if (days === null) return never;
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}

export default function SlowMovingPage() {
  const supabase = createClient();
  const [days, setDays] = useState(30);
  const [minPerWeek, setMinPerWeek] = useState('3');
  const [filter, setFilter] = useState<'all' | SlowMovingMenuItem['status']>('all');

  const minNum = Math.max(0, Number(minPerWeek) || 0);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['slow_moving_report', days, minNum],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_slow_moving_report', {
        p_days: days,
        p_min_per_week: minNum,
      });
      if (error) throw error;
      return data as SlowMovingReport;
    },
    staleTime: 60 * 1000,
  });

  const menuItems = (data?.menu_items || []).filter((m) => filter === 'all' || m.status === filter);
  const counts = {
    never: data?.menu_items.filter((m) => m.status === 'never').length ?? 0,
    not_in_period: data?.menu_items.filter((m) => m.status === 'not_in_period').length ?? 0,
    slow: data?.menu_items.filter((m) => m.status === 'slow').length ?? 0,
  };
  const stuckValue = (data?.stock_items || []).reduce((s, i) => s + Number(i.value), 0);

  const exportCsv = () => {
    if (!data) return;
    downloadCsv(`slow-moving-items-${data.from}-to-${data.to}`, data.menu_items, [
      { header: 'Item', value: (m) => m.name },
      { header: 'Category', value: (m) => m.category },
      { header: 'Price', value: (m) => Number(m.price) },
      { header: 'Status', value: (m) => STATUS_META[m.status].label },
      { header: 'Sold in period', value: (m) => Number(m.quantity) },
      { header: 'Revenue in period', value: (m) => Number(m.revenue) },
      { header: 'Last sold', value: (m) => (m.last_sold_at ? formatDate(m.last_sold_at) : 'Never') },
      { header: 'On menu', value: (m) => (m.is_available ? 'Yes' : 'Sold out') },
    ]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight md:text-3xl">
            <Snail className="h-6 w-6 text-sky-400" /> Slow-moving Items
          </h1>
          <p className="text-xs text-muted-foreground md:text-sm">
            Menu items that sell slowly or not at all, and stock that is sitting unused. From paid bills only.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={!data}>
          <Download className="mr-1 h-4 w-4" /> Export CSV
        </Button>
      </div>

      <Card className="border-border bg-card/60 p-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Period</Label>
            <div className="flex flex-wrap gap-1">
              {PERIODS.map((p) => (
                <Button key={p} size="sm" variant={days === p ? 'default' : 'outline'} onClick={() => setDays(p)}>
                  Last {p} days
                </Button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="min-week" className="text-xs">
              Slow if it sells less than (per week)
            </Label>
            <Input
              id="min-week"
              type="number"
              min={0}
              step="1"
              value={minPerWeek}
              onChange={(e) => setMinPerWeek(e.target.value)}
              className="h-9 w-28"
            />
          </div>
        </div>
      </Card>

      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading...
        </div>
      ) : isError ? (
        <p className="text-sm text-destructive">
          Could not load the report: {(error as Error)?.message}. Has migration 00031 been run?
        </p>
      ) : !data ? null : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { label: 'Never sold', value: counts.never },
              { label: `No sale in ${data.days} days`, value: counts.not_in_period },
              { label: `Slow (under ${fmtQty(Number(data.min_qty))} in ${data.days} days)`, value: counts.slow },
              { label: 'Money stuck in unused stock', value: formatMoney(stuckValue) },
            ].map((s) => (
              <Card key={s.label} className="border-border bg-card/60 p-4">
                <p className="text-[11px] text-muted-foreground">{s.label}</p>
                <p className="mt-1 truncate text-lg font-extrabold">{s.value}</p>
              </Card>
            ))}
          </div>

          <Card className="border-border bg-card/60">
            <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle className="text-base">Menu items</CardTitle>
                <CardDescription className="text-xs">
                  {formatDate(data.from)} to {formatDate(data.to)} · {data.ok_count} other item
                  {data.ok_count === 1 ? '' : 's'} sell well
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-1">
                {(['all', 'never', 'not_in_period', 'slow'] as const).map((f) => (
                  <Button key={f} size="sm" variant={filter === f ? 'default' : 'outline'} onClick={() => setFilter(f)}>
                    {f === 'all' ? 'All' : STATUS_META[f].label}
                  </Button>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              {menuItems.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nothing here. Every item is selling well. 🎉</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Item</th>
                        <th className="py-2 pr-3 font-medium">Status</th>
                        <th className="py-2 pr-3 text-right font-medium">Sold</th>
                        <th className="py-2 pr-3 text-right font-medium">Revenue</th>
                        <th className="py-2 font-medium">Last sold</th>
                      </tr>
                    </thead>
                    <tbody>
                      {menuItems.map((m) => (
                        <tr key={m.menu_item_id} className="border-b last:border-0">
                          <td className="py-2 pr-3">
                            <div className="font-semibold text-foreground">{m.name}</div>
                            <div className="text-[11px] text-muted-foreground">
                              {m.category} · {formatMoney(Number(m.price))}
                              {!m.is_available && ' · sold out'}
                              {m.is_new && ' · added recently'}
                            </div>
                          </td>
                          <td className="py-2 pr-3">
                            <Badge variant="outline" className={`text-[10px] ${STATUS_META[m.status].className}`}>
                              {STATUS_META[m.status].label}
                            </Badge>
                          </td>
                          <td className="py-2 pr-3 text-right font-semibold">{Number(m.quantity)}</td>
                          <td className="py-2 pr-3 text-right">{formatMoney(Number(m.revenue))}</td>
                          <td className="py-2 text-muted-foreground">{sinceLabel(m.days_since_sale, 'Never')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card/60">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Package className="h-4 w-4 text-primary" /> Stock not used in {data.days} days
              </CardTitle>
              <CardDescription className="text-xs">
                Stock on hand that no order used in this period (usage comes from recipes on the Menu page). Buy less of
                these, or use them up in a special.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.stock_items.length === 0 ? (
                <p className="text-xs text-muted-foreground">All stock on hand was used in this period.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.stock_items.map((s) => (
                    <li key={s.item_id} className="flex items-center justify-between gap-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">{s.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {fmtQty(Number(s.current_stock))} {s.unit} · last used{' '}
                          {sinceLabel(s.days_since_use, 'never').toLowerCase()}
                        </p>
                      </div>
                      <span className="shrink-0 font-semibold">{formatMoney(Number(s.value))}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO, startOfMonth, subDays, subMonths, endOfMonth } from 'date-fns';
import { createClient } from '@/lib/supabase/client';
import { ItemSalesReport } from '@/types/database';
import { formatMoney, formatDate, todayInIndia } from '@/lib/format';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Award, Loader2, TrendingDown, Layers } from 'lucide-react';

type Preset = 'today' | '7d' | '30d' | 'month' | 'last_month' | 'custom';

const ymd = (d: Date) => format(d, 'yyyy-MM-dd');

function rangeFor(preset: Exclude<Preset, 'custom'>): { from: string; to: string } {
  const today = parseISO(todayInIndia());
  switch (preset) {
    case 'today':
      return { from: ymd(today), to: ymd(today) };
    case '7d':
      return { from: ymd(subDays(today, 6)), to: ymd(today) };
    case '30d':
      return { from: ymd(subDays(today, 29)), to: ymd(today) };
    case 'month':
      return { from: ymd(startOfMonth(today)), to: ymd(today) };
    case 'last_month': {
      const lm = subMonths(today, 1);
      return { from: ymd(startOfMonth(lm)), to: ymd(endOfMonth(lm)) };
    }
  }
}

const PRESETS: Array<{ key: Exclude<Preset, 'custom'>; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
];

export default function BestSellersPage() {
  const supabase = createClient();
  const [preset, setPreset] = useState<Preset>('7d');
  const [range, setRange] = useState(rangeFor('7d'));
  const [sortBy, setSortBy] = useState<'quantity' | 'revenue'>('quantity');

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['item_sales_report', range.from, range.to],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_item_sales_report', {
        p_from: range.from,
        p_to: range.to,
      });
      if (error) throw error;
      return data as ItemSalesReport;
    },
    enabled: !!range.from && !!range.to && range.from <= range.to,
    staleTime: 60 * 1000,
  });

  const items = [...(data?.items || [])].sort((a, b) =>
    sortBy === 'quantity' ? b.quantity - a.quantity || b.revenue - a.revenue : b.revenue - a.revenue
  );
  const maxVal = Math.max(1, ...items.map((i) => Number(sortBy === 'quantity' ? i.quantity : i.revenue)));
  const top = items[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight md:text-3xl">
            <Award className="h-6 w-6 text-yellow-400" /> Best Sellers
          </h1>
          <p className="text-xs text-muted-foreground md:text-sm">
            Which items sell the most, from paid bills only (removed items are not counted).
          </p>
        </div>
      </div>

      <Card className="border-border bg-card/60 p-4">
        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((p) => (
            <Button
              key={p.key}
              size="sm"
              variant={preset === p.key ? 'default' : 'outline'}
              onClick={() => {
                setPreset(p.key);
                setRange(rangeFor(p.key));
              }}
            >
              {p.label}
            </Button>
          ))}
          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={range.from}
              max={range.to}
              onChange={(e) => {
                setPreset('custom');
                setRange((r) => ({ ...r, from: e.target.value }));
              }}
              className="h-9 w-[150px] text-xs"
            />
            <span className="text-xs text-muted-foreground">to</span>
            <Input
              type="date"
              value={range.to}
              min={range.from}
              max={todayInIndia()}
              onChange={(e) => {
                setPreset('custom');
                setRange((r) => ({ ...r, to: e.target.value }));
              }}
              className="h-9 w-[150px] text-xs"
            />
          </div>
        </div>
      </Card>

      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading item sales...
        </div>
      ) : isError ? (
        <p className="text-sm text-destructive">
          Could not load the report: {(error as Error)?.message}. Has migration 00015 been run?
        </p>
      ) : !data ? null : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { label: 'Items sold', value: Number(data.total_quantity).toLocaleString('en-IN') },
              { label: 'Item revenue (before discount/GST)', value: formatMoney(Number(data.total_revenue)) },
              { label: 'Top item', value: top ? top.name : '—' },
              {
                label: 'Avg items per day',
                value: (Number(data.total_quantity) / Math.max(1, data.days)).toFixed(1),
              },
            ].map((s) => (
              <Card key={s.label} className="border-border bg-card/60 p-4">
                <p className="text-[11px] text-muted-foreground">{s.label}</p>
                <p className="mt-1 truncate text-lg font-extrabold">{s.value}</p>
              </Card>
            ))}
          </div>

          <Card className="border-border bg-card/60">
            <CardHeader className="flex flex-row items-start justify-between gap-3 pb-3">
              <div>
                <CardTitle className="text-base">Item ranking</CardTitle>
                <CardDescription className="text-xs">
                  {formatDate(data.from)} to {formatDate(data.to)} · {data.days} day{data.days > 1 ? 's' : ''}
                </CardDescription>
              </div>
              <div className="flex gap-1">
                <Button size="sm" variant={sortBy === 'quantity' ? 'default' : 'outline'} onClick={() => setSortBy('quantity')}>
                  By quantity
                </Button>
                <Button size="sm" variant={sortBy === 'revenue' ? 'default' : 'outline'} onClick={() => setSortBy('revenue')}>
                  By revenue
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {items.length === 0 ? (
                <p className="text-xs text-muted-foreground">No paid bills in this period.</p>
              ) : (
                <ol className="space-y-2.5">
                  {items.map((i, idx) => {
                    const val = Number(sortBy === 'quantity' ? i.quantity : i.revenue);
                    return (
                      <li key={i.menu_item_id} className="space-y-1">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                                idx < 3 ? 'bg-yellow-400/20 text-yellow-500' : 'bg-muted text-muted-foreground'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <span className="truncate font-semibold">{i.name}</span>
                            <Badge variant="secondary" className="hidden text-[10px] sm:inline-flex">
                              {i.category}
                            </Badge>
                          </div>
                          <div className="flex shrink-0 items-center gap-3 text-right">
                            <span className="w-14 font-bold">{Number(i.quantity)} sold</span>
                            <span className="w-20 font-semibold text-primary">{formatMoney(Number(i.revenue))}</span>
                            <span className="hidden w-12 text-muted-foreground sm:inline">
                              {i.revenue_share_pct ?? 0}%
                            </span>
                          </div>
                        </div>
                        <div className="ml-8 h-1.5 rounded-full bg-muted/40">
                          <div className="h-1.5 rounded-full bg-primary/70" style={{ width: `${(val / maxVal) * 100}%` }} />
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card className="border-border bg-card/60">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Layers className="h-4 w-4 text-primary" /> By category
                </CardTitle>
              </CardHeader>
              <CardContent>
                {data.categories.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No sales.</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {data.categories.map((c) => (
                      <li key={c.category} className="flex items-center justify-between py-2 text-xs">
                        <span className="font-medium">{c.category}</span>
                        <span>
                          <span className="mr-3 text-muted-foreground">{Number(c.quantity)} sold</span>
                          <span className="font-semibold">{formatMoney(Number(c.revenue))}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card className="border-border bg-card/60">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <TrendingDown className="h-4 w-4 text-destructive" /> Not sold in this period
                </CardTitle>
                <CardDescription className="text-xs">
                  Consider promoting these, or removing them from the menu.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.not_sold.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Every menu item sold at least once. 🎉</p>
                ) : (
                  <ul className="flex flex-wrap gap-2">
                    {data.not_sold.map((n) => (
                      <li key={n.menu_item_id}>
                        <Badge variant="outline" className="text-[11px]">
                          {n.name}
                          {!n.is_available && <span className="ml-1 text-muted-foreground">(sold out)</span>}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

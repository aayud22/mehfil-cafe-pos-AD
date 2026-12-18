'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO, startOfMonth, subDays, subMonths, endOfMonth } from 'date-fns';
import { createClient } from '@/lib/supabase/client';
import { PeakHoursReport, PeakHourRow } from '@/types/database';
import { formatDate, formatMoney, todayInIndia } from '@/lib/format';
import { downloadCsv } from '@/lib/csv';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Clock4, Download, Loader2 } from 'lucide-react';

type Preset = '7d' | '30d' | 'month' | 'last_month' | '90d' | 'custom';
type Metric = 'sales' | 'bills';

const ymd = (d: Date) => format(d, 'yyyy-MM-dd');

function rangeFor(preset: Exclude<Preset, 'custom'>): { from: string; to: string } {
  const today = parseISO(todayInIndia());
  switch (preset) {
    case '7d':
      return { from: ymd(subDays(today, 6)), to: ymd(today) };
    case '30d':
      return { from: ymd(subDays(today, 29)), to: ymd(today) };
    case '90d':
      return { from: ymd(subDays(today, 89)), to: ymd(today) };
    case 'month':
      return { from: ymd(startOfMonth(today)), to: ymd(today) };
    case 'last_month': {
      const lm = subMonths(today, 1);
      return { from: ymd(startOfMonth(lm)), to: ymd(endOfMonth(lm)) };
    }
  }
}

const PRESETS: Array<{ key: Exclude<Preset, 'custom'>; label: string }> = [
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: '90d', label: 'Last 90 days' },
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
];

const DOW = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const hourLabel = (h: number) => {
  const suffix = h < 12 ? 'am' : 'pm';
  const n = h % 12 === 0 ? 12 : h % 12;
  return `${n}${suffix}`;
};
const slotLabel = (h: number) => `${hourLabel(h)}–${hourLabel((h + 1) % 24)}`;

export default function PeakHoursPage() {
  const supabase = createClient();
  const [preset, setPreset] = useState<Preset>('30d');
  const [range, setRange] = useState(rangeFor('30d'));
  const [metric, setMetric] = useState<Metric>('sales');
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['peak_hours_report', range.from, range.to],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_peak_hours_report', { p_from: range.from, p_to: range.to });
      if (error) throw error;
      return data as PeakHoursReport;
    },
    enabled: !!range.from && !!range.to && range.from <= range.to,
    staleTime: 60 * 1000,
  });

  // Only show the hours the cafe actually had bills in (first to last), so the chart is not mostly empty
  const hours: PeakHourRow[] = useMemo(() => {
    const rows = (data?.hours || []).map((h) => ({ ...h, sales: Number(h.sales), avg_bill: Number(h.avg_bill) }));
    if (!rows.length) return [];
    const byHr = new Map(rows.map((r) => [r.hr, r]));
    const first = rows[0].hr;
    const last = rows[rows.length - 1].hr;
    const out: PeakHourRow[] = [];
    for (let h = first; h <= last; h++) {
      out.push(byHr.get(h) || { hr: h, bills: 0, sales: 0, items: 0, avg_bill: 0, dine_in: 0, takeaway: 0, delivery: 0 });
    }
    return out;
  }, [data]);

  const val = (h: PeakHourRow) => (metric === 'sales' ? h.sales : h.bills);
  const maxVal = Math.max(1, ...hours.map(val));
  const ranked = [...hours].filter((h) => h.bills > 0).sort((a, b) => b.sales - a.sales);
  const busiest = ranked.slice(0, 3);
  const quietest = [...ranked].reverse().slice(0, 3);
  const days = data?.days || 1;

  const heat = useMemo(() => {
    const m = new Map<string, { bills: number; sales: number }>();
    (data?.heatmap || []).forEach((c) => m.set(`${c.dow}-${c.hr}`, { bills: c.bills, sales: Number(c.sales) }));
    return m;
  }, [data]);
  const heatMax = Math.max(1, ...(data?.heatmap || []).map((c) => (metric === 'sales' ? Number(c.sales) : c.bills)));
  const bestDay = [...(data?.weekdays || [])].sort((a, b) => Number(b.avg_sales) - Number(a.avg_sales))[0];

  const exportCsv = () => {
    if (!data) return;
    downloadCsv(`peak-hours-${data.from}-to-${data.to}`, hours, [
      { header: 'Hour', value: (h) => slotLabel(h.hr) },
      { header: 'Bills', value: (h) => h.bills },
      { header: 'Net sales', value: (h) => h.sales },
      { header: 'Avg sales per day', value: (h) => Math.round((h.sales / days) * 100) / 100 },
      { header: 'Items sold', value: (h) => h.items },
      { header: 'Avg bill', value: (h) => h.avg_bill },
      { header: 'Dine-in', value: (h) => h.dine_in },
      { header: 'Takeaway', value: (h) => h.takeaway },
      { header: 'Delivery', value: (h) => h.delivery },
    ]);
  };

  const hovered = hover !== null ? hours.find((h) => h.hr === hover) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight md:text-3xl">
            <Clock4 className="h-6 w-6 text-violet-400" /> Peak Hours
          </h1>
          <p className="text-xs text-muted-foreground md:text-sm">
            When the cafe sells the most, by hour and by day (India time, paid bills, after refunds).
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={!data || hours.length === 0}>
          <Download className="mr-1 h-4 w-4" /> Export CSV
        </Button>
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
          <div className="ml-auto flex gap-1">
            <Button size="sm" variant={metric === 'sales' ? 'default' : 'outline'} onClick={() => setMetric('sales')}>
              Sales
            </Button>
            <Button size="sm" variant={metric === 'bills' ? 'default' : 'outline'} onClick={() => setMetric('bills')}>
              Bills
            </Button>
          </div>
        </div>
      </Card>

      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading...
        </div>
      ) : isError ? (
        <p className="text-sm text-destructive">
          Could not load the report: {(error as Error)?.message}. Has migration 00032 been run?
        </p>
      ) : !data ? null : hours.length === 0 ? (
        <Card className="border-dashed p-10 text-center text-sm text-muted-foreground">No paid bills in this period.</Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { label: 'Busiest hour', value: busiest[0] ? slotLabel(busiest[0].hr) : '—' },
              {
                label: 'Busiest hour sales per day',
                value: busiest[0] ? formatMoney(Math.round(busiest[0].sales / days)) : '—',
              },
              { label: 'Best weekday (avg sales)', value: bestDay && bestDay.bills > 0 ? DOW[bestDay.dow] : '—' },
              { label: 'Bills in period', value: Number(data.total_bills).toLocaleString('en-IN') },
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
                <CardTitle className="text-base">{metric === 'sales' ? 'Net sales' : 'Bills'} by hour</CardTitle>
                <CardDescription className="text-xs">
                  {formatDate(data.from)} to {formatDate(data.to)} · {days} day{days > 1 ? 's' : ''} · hover a bar for
                  details
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={() => setShowTable((v) => !v)}>
                {showTable ? 'Show chart' : 'Show table'}
              </Button>
            </CardHeader>
            <CardContent>
              {showTable ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Hour</th>
                        <th className="py-2 pr-3 text-right font-medium">Bills</th>
                        <th className="py-2 pr-3 text-right font-medium">Net sales</th>
                        <th className="py-2 pr-3 text-right font-medium">Per day</th>
                        <th className="py-2 pr-3 text-right font-medium">Avg bill</th>
                        <th className="py-2 text-right font-medium">Dine-in / Takeaway / Delivery</th>
                      </tr>
                    </thead>
                    <tbody>
                      {hours.map((h) => (
                        <tr key={h.hr} className="border-b last:border-0">
                          <td className="py-1.5 pr-3 font-medium">{slotLabel(h.hr)}</td>
                          <td className="py-1.5 pr-3 text-right">{h.bills}</td>
                          <td className="py-1.5 pr-3 text-right">{formatMoney(h.sales)}</td>
                          <td className="py-1.5 pr-3 text-right">{formatMoney(Math.round(h.sales / days))}</td>
                          <td className="py-1.5 pr-3 text-right">{formatMoney(h.avg_bill)}</td>
                          <td className="py-1.5 text-right text-muted-foreground">
                            {h.dine_in} / {h.takeaway} / {h.delivery}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="h-5 text-xs text-muted-foreground">
                    {hovered ? (
                      <span>
                        <strong className="text-foreground">{slotLabel(hovered.hr)}</strong> · {hovered.bills} bills ·{' '}
                        {formatMoney(hovered.sales)} ({formatMoney(Math.round(hovered.sales / days))}/day) · avg bill{' '}
                        {formatMoney(hovered.avg_bill)}
                      </span>
                    ) : (
                      'Hover or tap a bar'
                    )}
                  </div>
                  <div className="flex h-48 items-end gap-[2px] border-b border-border" onMouseLeave={() => setHover(null)}>
                    {hours.map((h) => {
                      const v = val(h);
                      const isTop = busiest.some((b) => b.hr === h.hr);
                      return (
                        <button
                          key={h.hr}
                          type="button"
                          className="group flex h-full flex-1 items-end"
                          onMouseEnter={() => setHover(h.hr)}
                          onFocus={() => setHover(h.hr)}
                          onClick={() => setHover(h.hr)}
                          aria-label={`${slotLabel(h.hr)}: ${h.bills} bills, ${formatMoney(h.sales)}`}
                        >
                          <div
                            className={`w-full rounded-t-[4px] transition-colors ${
                              hover === h.hr ? 'bg-primary' : isTop ? 'bg-primary/85' : 'bg-primary/45'
                            }`}
                            style={{ height: `${v > 0 ? Math.max(2, (v / maxVal) * 100) : 0}%` }}
                          />
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-[2px] text-[10px] text-muted-foreground">
                    {hours.map((h, i) => (
                      <span key={h.hr} className="flex-1 text-center">
                        {i % 2 === 0 || hours.length <= 12 ? hourLabel(h.hr) : ''}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card className="border-border bg-card/60">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Busiest hours</CardTitle>
                <CardDescription className="text-xs">Keep more staff and stock ready at these times.</CardDescription>
              </CardHeader>
              <CardContent>
                <ol className="space-y-2 text-xs">
                  {busiest.map((h, i) => (
                    <li key={h.hr} className="flex items-center justify-between">
                      <span>
                        <span className="mr-2 font-bold text-primary">{i + 1}.</span>
                        {slotLabel(h.hr)}
                      </span>
                      <span className="font-semibold">
                        {formatMoney(Math.round(h.sales / days))}/day · {(h.bills / days).toFixed(1)} bills/day
                      </span>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
            <Card className="border-border bg-card/60">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Quietest hours</CardTitle>
                <CardDescription className="text-xs">A good time for a happy hour or an offer.</CardDescription>
              </CardHeader>
              <CardContent>
                <ol className="space-y-2 text-xs">
                  {quietest.map((h) => (
                    <li key={h.hr} className="flex items-center justify-between">
                      <span>{slotLabel(h.hr)}</span>
                      <span className="font-semibold">
                        {formatMoney(Math.round(h.sales / days))}/day · {(h.bills / days).toFixed(1)} bills/day
                      </span>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          </div>

          <Card className="border-border bg-card/60">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Day × hour</CardTitle>
              <CardDescription className="text-xs">
                Darker means more {metric === 'sales' ? 'sales' : 'bills'}. Hover a cell for the numbers.
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="border-separate" style={{ borderSpacing: 2 }}>
                <thead>
                  <tr>
                    <th />
                    {hours.map((h) => (
                      <th key={h.hr} className="px-0.5 text-[10px] font-normal text-muted-foreground">
                        {hourLabel(h.hr)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                    <tr key={d}>
                      <td className="pr-2 text-[11px] text-muted-foreground">{DOW[d]}</td>
                      {hours.map((h) => {
                        const c = heat.get(`${d}-${h.hr}`);
                        const v = c ? (metric === 'sales' ? c.sales : c.bills) : 0;
                        const alpha = v > 0 ? 0.12 + 0.88 * (v / heatMax) : 0;
                        return (
                          <td
                            key={h.hr}
                            title={`${DOW[d]} ${slotLabel(h.hr)}: ${c?.bills ?? 0} bills, ${formatMoney(c?.sales ?? 0)}`}
                            className="h-7 min-w-[28px] rounded-[4px] bg-muted/30"
                            style={v > 0 ? { backgroundColor: `hsl(var(--primary) / ${alpha.toFixed(2)})` } : undefined}
                          />
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

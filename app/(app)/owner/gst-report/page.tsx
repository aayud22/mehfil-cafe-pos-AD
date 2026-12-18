'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO, startOfMonth, subMonths, endOfMonth, startOfQuarter, subQuarters, endOfQuarter } from 'date-fns';
import { createClient } from '@/lib/supabase/client';
import { GstReport } from '@/types/database';
import { formatDate, formatDateTime, formatMoney, todayInIndia } from '@/lib/format';
import { downloadCsv } from '@/lib/csv';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Download, Landmark, Loader2, Printer } from 'lucide-react';

type Preset = 'month' | 'last_month' | 'quarter' | 'last_quarter' | 'custom';

const ymd = (d: Date) => format(d, 'yyyy-MM-dd');

function rangeFor(preset: Exclude<Preset, 'custom'>): { from: string; to: string } {
  const today = parseISO(todayInIndia());
  switch (preset) {
    case 'month':
      return { from: ymd(startOfMonth(today)), to: ymd(today) };
    case 'last_month': {
      const lm = subMonths(today, 1);
      return { from: ymd(startOfMonth(lm)), to: ymd(endOfMonth(lm)) };
    }
    case 'quarter':
      return { from: ymd(startOfQuarter(today)), to: ymd(today) };
    case 'last_quarter': {
      const lq = subQuarters(today, 1);
      return { from: ymd(startOfQuarter(lq)), to: ymd(endOfQuarter(lq)) };
    }
  }
}

const PRESETS: Array<{ key: Exclude<Preset, 'custom'>; label: string }> = [
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'quarter', label: 'This quarter' },
  { key: 'last_quarter', label: 'Last quarter' },
];

const n = (v: unknown) => Number(v ?? 0);
const ORDER_TYPE: Record<string, string> = { dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery' };

export default function GstReportPage() {
  const supabase = createClient();
  const [preset, setPreset] = useState<Preset>('last_month');
  const [range, setRange] = useState(rangeFor('last_month'));
  const [exporting, setExporting] = useState(false);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['gst_report', range.from, range.to],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_gst_report', { p_from: range.from, p_to: range.to });
      if (error) throw error;
      return data as GstReport;
    },
    enabled: !!range.from && !!range.to && range.from <= range.to,
    staleTime: 60 * 1000,
  });

  const s = data?.summary;

  const exportDaily = () => {
    if (!data) return;
    downloadCsv(`gst-daily-${data.from}-to-${data.to}`, data.daily, [
      { header: 'Date', value: (d) => d.day },
      { header: 'Bills', value: (d) => n(d.bills) },
      { header: 'Taxable value', value: (d) => n(d.taxable) },
      { header: 'CGST', value: (d) => n(d.cgst) },
      { header: 'SGST', value: (d) => n(d.sgst) },
      { header: 'Total GST', value: (d) => n(d.tax) },
      { header: 'Bill total', value: (d) => n(d.total) },
      { header: 'Refunds', value: (d) => n(d.refund_amount) },
      { header: 'GST in refunds', value: (d) => n(d.refund_tax) },
    ]);
  };

  const exportBills = async () => {
    if (!data) return;
    setExporting(true);
    const { data: full, error } = await supabase.rpc('get_gst_report', {
      p_from: range.from,
      p_to: range.to,
      p_include_bills: true,
    });
    setExporting(false);
    if (error) {
      toast.error('Could not export bills', { description: error.message });
      return;
    }
    const bills = (full as GstReport).bills || [];
    downloadCsv(`gst-bill-register-${range.from}-to-${range.to}`, bills, [
      { header: 'Bill ID', value: (b) => b.id.slice(0, 8).toUpperCase() },
      { header: 'Date & time', value: (b) => formatDateTime(b.created_at) },
      { header: 'Type', value: (b) => ORDER_TYPE[b.order_type] || b.order_type },
      { header: 'GST rate %', value: (b) => n(b.tax_rate) },
      { header: 'Taxable value', value: (b) => n(b.taxable) },
      { header: 'CGST', value: (b) => n(b.cgst) },
      { header: 'SGST', value: (b) => n(b.sgst) },
      { header: 'Round off', value: (b) => n(b.round_off) },
      { header: 'Bill total', value: (b) => n(b.total) },
    ]);
  };

  return (
    <div className="space-y-6 print:space-y-4">
      <div className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight md:text-3xl">
            <Landmark className="h-6 w-6 text-teal-400" /> GST Report
          </h1>
          <p className="text-xs text-muted-foreground md:text-sm">
            CGST and SGST collected on paid bills, by rate and by day, with GST in refunds taken out. Share this with
            your CA when filing GSTR-1 / GSTR-3B.
          </p>
          {data && (
            <p className="mt-1 text-xs text-muted-foreground">
              {data.cafe_name} · GSTIN: <strong className="text-foreground">{data.gstin || 'not set (add it in Settings)'}</strong>
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="outline" size="sm" onClick={exportDaily} disabled={!data}>
            <Download className="mr-1 h-4 w-4" /> Day-wise CSV
          </Button>
          <Button variant="outline" size="sm" onClick={exportBills} disabled={!data || exporting}>
            {exporting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Download className="mr-1 h-4 w-4" />}
            Bill register CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()} disabled={!data}>
            <Printer className="mr-1 h-4 w-4" /> Print
          </Button>
        </div>
      </div>

      <Card className="border-border bg-card/60 p-4 print:hidden">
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
          <Loader2 className="h-4 w-4 animate-spin" /> Loading...
        </div>
      ) : isError ? (
        <p className="text-sm text-destructive">
          Could not load the report: {(error as Error)?.message}. Has migration 00033 been run?
        </p>
      ) : !data || !s ? null : (
        <>
          <p className="text-sm font-semibold">
            {formatDate(data.from)} to {formatDate(data.to)}
          </p>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { label: 'Net taxable value', value: formatMoney(n(s.net_taxable)) },
              { label: 'Net CGST', value: formatMoney(n(s.net_cgst)) },
              { label: 'Net SGST', value: formatMoney(n(s.net_sgst)) },
              { label: 'Net GST payable', value: formatMoney(n(s.net_tax)) },
            ].map((t) => (
              <Card key={t.label} className="border-border bg-card/60 p-4">
                <p className="text-[11px] text-muted-foreground">{t.label}</p>
                <p className="mt-1 truncate text-lg font-extrabold">{t.value}</p>
              </Card>
            ))}
          </div>

          <Card className="border-border bg-card/60">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Summary</CardTitle>
              <CardDescription className="text-xs">
                Taxable value is after all discounts. Refunds are counted on the day they were given.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2 pr-3 font-medium" />
                      <th className="py-2 pr-3 text-right font-medium">Count</th>
                      <th className="py-2 pr-3 text-right font-medium">Taxable value</th>
                      <th className="py-2 pr-3 text-right font-medium">CGST</th>
                      <th className="py-2 pr-3 text-right font-medium">SGST</th>
                      <th className="py-2 text-right font-medium">Total GST</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b">
                      <td className="py-2 pr-3 font-medium">Sales (paid bills)</td>
                      <td className="py-2 pr-3 text-right">{s.bills}</td>
                      <td className="py-2 pr-3 text-right">{formatMoney(n(s.taxable))}</td>
                      <td className="py-2 pr-3 text-right">{formatMoney(n(s.cgst))}</td>
                      <td className="py-2 pr-3 text-right">{formatMoney(n(s.sgst))}</td>
                      <td className="py-2 text-right">{formatMoney(n(s.tax))}</td>
                    </tr>
                    <tr className="border-b text-destructive">
                      <td className="py-2 pr-3 font-medium">Less: refunds</td>
                      <td className="py-2 pr-3 text-right">{s.refunds}</td>
                      <td className="py-2 pr-3 text-right">−{formatMoney(n(s.refund_amount) - n(s.refund_tax))}</td>
                      <td className="py-2 pr-3 text-right">−{formatMoney(n(s.refund_cgst))}</td>
                      <td className="py-2 pr-3 text-right">−{formatMoney(n(s.refund_sgst))}</td>
                      <td className="py-2 text-right">−{formatMoney(n(s.refund_tax))}</td>
                    </tr>
                    <tr className="font-bold">
                      <td className="py-2 pr-3">Net</td>
                      <td className="py-2 pr-3" />
                      <td className="py-2 pr-3 text-right">{formatMoney(n(s.net_taxable))}</td>
                      <td className="py-2 pr-3 text-right">{formatMoney(n(s.net_cgst))}</td>
                      <td className="py-2 pr-3 text-right">{formatMoney(n(s.net_sgst))}</td>
                      <td className="py-2 text-right">{formatMoney(n(s.net_tax))}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-muted-foreground">
                <span>Bill total collected: {formatMoney(n(s.total))}</span>
                <span>Discounts given: {formatMoney(n(s.discount))}</span>
                <span>Round-off: {formatMoney(n(s.round_off))}</span>
                {s.zero_tax_bills > 0 && <span>Bills with no GST: {s.zero_tax_bills}</span>}
              </div>
            </CardContent>
          </Card>

          <Card className="border-border bg-card/60">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">By GST rate</CardTitle>
            </CardHeader>
            <CardContent>
              {data.by_rate.length === 0 ? (
                <p className="text-xs text-muted-foreground">No paid bills in this period.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Rate</th>
                        <th className="py-2 pr-3 text-right font-medium">Bills</th>
                        <th className="py-2 pr-3 text-right font-medium">Taxable value</th>
                        <th className="py-2 pr-3 text-right font-medium">CGST</th>
                        <th className="py-2 pr-3 text-right font-medium">SGST</th>
                        <th className="py-2 text-right font-medium">Bill total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.by_rate.map((r) => (
                        <tr key={r.tax_rate} className="border-b last:border-0">
                          <td className="py-2 pr-3 font-medium">
                            {n(r.tax_rate)}% ({n(r.tax_rate) / 2}% + {n(r.tax_rate) / 2}%)
                          </td>
                          <td className="py-2 pr-3 text-right">{r.bills}</td>
                          <td className="py-2 pr-3 text-right">{formatMoney(n(r.taxable))}</td>
                          <td className="py-2 pr-3 text-right">{formatMoney(n(r.cgst))}</td>
                          <td className="py-2 pr-3 text-right">{formatMoney(n(r.sgst))}</td>
                          <td className="py-2 text-right">{formatMoney(n(r.total))}</td>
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
              <CardTitle className="text-base">Day by day</CardTitle>
            </CardHeader>
            <CardContent>
              {data.daily.length === 0 ? (
                <p className="text-xs text-muted-foreground">No bills or refunds in this period.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Date</th>
                        <th className="py-2 pr-3 text-right font-medium">Bills</th>
                        <th className="py-2 pr-3 text-right font-medium">Taxable value</th>
                        <th className="py-2 pr-3 text-right font-medium">CGST</th>
                        <th className="py-2 pr-3 text-right font-medium">SGST</th>
                        <th className="py-2 pr-3 text-right font-medium">Bill total</th>
                        <th className="py-2 text-right font-medium">GST in refunds</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.daily.map((d) => (
                        <tr key={d.day} className="border-b last:border-0">
                          <td className="py-1.5 pr-3 font-medium">{formatDate(d.day)}</td>
                          <td className="py-1.5 pr-3 text-right">{d.bills}</td>
                          <td className="py-1.5 pr-3 text-right">{formatMoney(n(d.taxable))}</td>
                          <td className="py-1.5 pr-3 text-right">{formatMoney(n(d.cgst))}</td>
                          <td className="py-1.5 pr-3 text-right">{formatMoney(n(d.sgst))}</td>
                          <td className="py-1.5 pr-3 text-right">{formatMoney(n(d.total))}</td>
                          <td className="py-1.5 text-right text-destructive">
                            {n(d.refund_tax) > 0 ? `−${formatMoney(n(d.refund_tax))}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { formatDateTime, formatMoney } from '@/lib/format';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Loader2, MessageSquareHeart, Star } from 'lucide-react';
import { toast } from 'sonner';

interface FeedbackSummary {
  count: number;
  average: number | null;
  bills: number;
  by_rating: Record<string, number>;
  recent: {
    rating: number;
    comment: string | null;
    created_at: string;
    total: number;
    bill_id: string;
    table_label: string;
  }[];
}

const RANGES = [7, 30, 90] as const;

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex" aria-label={`${value} stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={`h-3.5 w-3.5 ${n <= value ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/40'}`} />
      ))}
    </span>
  );
}

export default function FeedbackPage() {
  const supabase = useMemo(() => createClient(), []);
  const [days, setDays] = useState<number>(30);
  const [data, setData] = useState<FeedbackSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    supabase.rpc('get_feedback_summary', { p_days: days }).then(({ data: d, error }) => {
      if (error) toast.error('Could not load feedback', { description: error.message });
      setData((d as FeedbackSummary) || null);
      setLoading(false);
    });
  }, [supabase, days]);

  const maxCount = Math.max(1, ...Object.values(data?.by_rating || {}).map(Number));
  const responseRate = data && data.bills > 0 ? Math.round((data.count / data.bills) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border pb-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight flex items-center gap-2">
            <MessageSquareHeart className="h-7 w-7 text-primary" /> Customer Feedback
          </h1>
          <p className="text-xs md:text-sm text-muted-foreground">
            Ratings from the link on WhatsApp bills and the QR on printed receipts.
          </p>
        </div>
        <div className="flex gap-1">
          {RANGES.map((d) => (
            <Button key={d} size="sm" variant={days === d ? 'default' : 'outline'} onClick={() => setDays(d)} className="h-9 text-xs">
              {d} days
            </Button>
          ))}
        </div>
      </div>

      {loading || !data ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card className="p-5">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Average rating</p>
              <p className="mt-1 text-3xl font-black">{data.average ? Number(data.average).toFixed(1) : '–'}</p>
              {data.average && <Stars value={Math.round(Number(data.average))} />}
            </Card>
            <Card className="p-5">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Feedback received</p>
              <p className="mt-1 text-3xl font-black">{data.count}</p>
              <p className="text-xs text-muted-foreground">
                from {data.bills} bills ({responseRate}%)
              </p>
            </Card>
            <Card className="p-5 space-y-1.5">
              {[5, 4, 3, 2, 1].map((r) => {
                const n = Number(data.by_rating?.[String(r)] || 0);
                return (
                  <div key={r} className="flex items-center gap-2 text-xs">
                    <span className="w-4 font-bold">{r}</span>
                    <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                    <div className="h-2 flex-1 rounded-full bg-muted">
                      <div className="h-2 rounded-full bg-amber-400" style={{ width: `${(n / maxCount) * 100}%` }} />
                    </div>
                    <span className="w-6 text-right tabular-nums">{n}</span>
                  </div>
                );
              })}
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Recent feedback</CardTitle>
            </CardHeader>
            <CardContent>
              {data.recent.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No feedback in this period yet.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.recent.map((f) => (
                    <li key={f.bill_id} className="py-3">
                      <div className="flex items-center justify-between gap-2">
                        <Stars value={f.rating} />
                        <span className="text-[11px] text-muted-foreground">
                          {formatDateTime(f.created_at)} · {f.table_label ? `Table ${f.table_label}` : 'Takeaway'} ·{' '}
                          {formatMoney(f.total)}
                        </span>
                      </div>
                      {f.comment && <p className="mt-1 text-sm">{f.comment}</p>}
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

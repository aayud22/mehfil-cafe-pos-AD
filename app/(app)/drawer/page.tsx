'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { CashMovement, CashShift, CurrentCashShift } from '@/types/database';
import { openShiftAction, addCashMovementAction, closeShiftAction } from '@/app/actions/cash-drawer';
import { formatMoney, formatDateTime, formatTime } from '@/lib/format';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ArrowDownToLine, ArrowUpFromLine, Loader2, Lock, RefreshCw, Vault } from 'lucide-react';

const num = (v: unknown) => Number(v ?? 0);

function DiffBadge({ diff }: { diff: number }) {
  if (Math.abs(diff) < 0.005) {
    return <Badge className="bg-emerald-500/15 text-emerald-500 border-emerald-500/30">Matched</Badge>;
  }
  if (diff < 0) {
    return <Badge className="bg-destructive/15 text-destructive border-destructive/30">Short {formatMoney(-diff)}</Badge>;
  }
  return <Badge className="bg-amber-500/15 text-amber-500 border-amber-500/30">Extra {formatMoney(diff)}</Badge>;
}

export default function CashDrawerPage() {
  const supabase = useMemo(() => createClient(), []);
  const [loading, setLoading] = useState(true);
  const [current, setCurrent] = useState<CurrentCashShift | null>(null);
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [history, setHistory] = useState<CashShift[]>([]);
  const [busy, setBusy] = useState(false);

  const [openingCash, setOpeningCash] = useState('');
  const [openingNote, setOpeningNote] = useState('');

  const [moveKind, setMoveKind] = useState<'in' | 'out' | null>(null);
  const [moveAmount, setMoveAmount] = useState('');
  const [moveReason, setMoveReason] = useState('');

  const [counted, setCounted] = useState('');
  const [closingNote, setClosingNote] = useState('');

  const load = useCallback(async () => {
    const [cur, hist] = await Promise.all([
      supabase.rpc('get_current_cash_shift'),
      supabase
        .from('cash_shifts')
        .select('*')
        .eq('status', 'closed')
        .order('closed_at', { ascending: false })
        .limit(20),
    ]);
    if (cur.error) toast.error(cur.error.message);
    const shift = (cur.data as CurrentCashShift | null) || null;
    setCurrent(shift);
    setHistory((hist.data as CashShift[]) || []);
    if (shift) {
      const { data } = await supabase
        .from('cash_movements')
        .select('*')
        .eq('shift_id', shift.id)
        .order('created_at', { ascending: false });
      setMovements((data as CashMovement[]) || []);
    } else {
      setMovements([]);
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 30000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  const handleOpen = async () => {
    setBusy(true);
    const res = await openShiftAction({ opening_cash: openingCash as unknown as number, note: openingNote });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success('Shift opened');
    setOpeningCash('');
    setOpeningNote('');
    load();
  };

  const handleMovement = async () => {
    if (!moveKind) return;
    setBusy(true);
    const res = await addCashMovementAction({ kind: moveKind, amount: moveAmount as unknown as number, reason: moveReason });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success(moveKind === 'in' ? 'Cash in recorded' : 'Cash out recorded');
    setMoveKind(null);
    setMoveAmount('');
    setMoveReason('');
    load();
  };

  const expected = current ? num(current.expected_cash) : 0;
  const countedNum = counted.trim() === '' ? null : Number(counted);
  const liveDiff = countedNum === null || Number.isNaN(countedNum) ? null : Math.round((countedNum - expected) * 100) / 100;
  const needsNote = liveDiff !== null && Math.abs(liveDiff) >= 0.005;

  const handleClose = async () => {
    if (needsNote && !closingNote.trim()) {
      toast.error('Cash does not match. Please write a note about the difference.');
      return;
    }
    setBusy(true);
    const res = await closeShiftAction({ counted_cash: counted as unknown as number, note: closingNote });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    const d = num(res.result?.difference);
    if (Math.abs(d) < 0.005) toast.success('Shift closed. Cash matched.');
    else toast.warning(`Shift closed. Cash ${d < 0 ? 'short' : 'extra'} by ${formatMoney(Math.abs(d))}.`);
    setCounted('');
    setClosingNote('');
    load();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Vault className="h-6 w-6 text-emerald-500" /> Cash Drawer
          </h1>
          <p className="text-sm text-muted-foreground">
            Open a shift with the starting cash, record cash taken out or put in, and count the drawer at closing.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="h-4 w-4 mr-1" /> Refresh
        </Button>
      </div>

      {!current ? (
        <Card>
          <CardHeader>
            <CardTitle>Open a shift</CardTitle>
            <CardDescription>Count the cash in the drawer before you start billing.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="opening">Opening cash (₹)</Label>
                <Input
                  id="opening"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  placeholder="e.g. 2000"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="opening-note">Note (optional)</Label>
                <Input
                  id="opening-note"
                  value={openingNote}
                  maxLength={200}
                  onChange={(e) => setOpeningNote(e.target.value)}
                  placeholder="e.g. Morning shift"
                />
              </div>
            </div>
            <Button onClick={handleOpen} disabled={busy || openingCash.trim() === ''}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Open shift
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2">
                <span>Current shift</span>
                <Badge className="bg-emerald-500/15 text-emerald-500 border-emerald-500/30">Open</Badge>
              </CardTitle>
              <CardDescription>
                Opened {formatDateTime(current.opened_at)}
                {current.opened_by_name ? ` by ${current.opened_by_name}` : ''}
                {current.opening_note ? ` · ${current.opening_note}` : ''}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border divide-y text-sm">
                <div className="flex justify-between p-3">
                  <span>Opening cash</span>
                  <span>{formatMoney(num(current.opening_cash))}</span>
                </div>
                <div className="flex justify-between p-3">
                  <span>+ Cash sales</span>
                  <span className="text-emerald-500">{formatMoney(num(current.cash_sales))}</span>
                </div>
                <div className="flex justify-between p-3">
                  <span>− Cash refunds</span>
                  <span className="text-destructive">{formatMoney(num(current.cash_refunds))}</span>
                </div>
                <div className="flex justify-between p-3">
                  <span>+ Cash in</span>
                  <span className="text-emerald-500">{formatMoney(num(current.cash_in))}</span>
                </div>
                <div className="flex justify-between p-3">
                  <span>− Cash out</span>
                  <span className="text-destructive">{formatMoney(num(current.cash_out))}</span>
                </div>
                <div className="flex justify-between p-3 font-semibold text-base">
                  <span>Expected in drawer</span>
                  <span>{formatMoney(expected)}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => setMoveKind('in')}>
                  <ArrowDownToLine className="h-4 w-4 mr-1 text-emerald-500" /> Cash in
                </Button>
                <Button variant="outline" onClick={() => setMoveKind('out')}>
                  <ArrowUpFromLine className="h-4 w-4 mr-1 text-destructive" /> Cash out
                </Button>
              </div>

              {movements.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-medium">Cash in / out this shift</p>
                  <div className="rounded-lg border divide-y text-sm">
                    {movements.map((m) => (
                      <div key={m.id} className="flex items-center justify-between gap-3 p-3">
                        <div className="min-w-0">
                          <p className="truncate">{m.reason}</p>
                          <p className="text-xs text-muted-foreground">{formatTime(m.created_at)}</p>
                        </div>
                        <span className={m.kind === 'in' ? 'text-emerald-500' : 'text-destructive'}>
                          {m.kind === 'in' ? '+' : '−'}
                          {formatMoney(num(m.amount))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Lock className="h-5 w-5" /> Close shift
              </CardTitle>
              <CardDescription>Count all the cash in the drawer and enter the total.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="counted">Counted cash (₹)</Label>
                  <Input
                    id="counted"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    value={counted}
                    onChange={(e) => setCounted(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Difference</Label>
                  <div className="h-10 flex items-center">
                    {liveDiff === null ? (
                      <span className="text-sm text-muted-foreground">Enter the counted cash</span>
                    ) : (
                      <DiffBadge diff={liveDiff} />
                    )}
                  </div>
                </div>
              </div>
              {needsNote && (
                <div className="space-y-2">
                  <Label htmlFor="closing-note">Reason for the difference</Label>
                  <Input
                    id="closing-note"
                    value={closingNote}
                    maxLength={200}
                    onChange={(e) => setClosingNote(e.target.value)}
                    placeholder="e.g. Gave ₹20 change extra"
                  />
                </div>
              )}
              <Button onClick={handleClose} disabled={busy || counted.trim() === ''}>
                {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Close shift
              </Button>
            </CardContent>
          </Card>
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Past shifts</CardTitle>
          <CardDescription>The last 20 closed shifts.</CardDescription>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No closed shifts yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground border-b">
                    <th className="py-2 pr-3 font-medium">Shift</th>
                    <th className="py-2 pr-3 font-medium text-right">Opening</th>
                    <th className="py-2 pr-3 font-medium text-right">Cash sales</th>
                    <th className="py-2 pr-3 font-medium text-right">Expected</th>
                    <th className="py-2 pr-3 font-medium text-right">Counted</th>
                    <th className="py-2 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((s) => (
                    <tr key={s.id} className="border-b last:border-0 align-top">
                      <td className="py-2 pr-3">
                        <div>{formatDateTime(s.opened_at)}</div>
                        <div className="text-xs text-muted-foreground">
                          to {s.closed_at ? formatTime(s.closed_at) : '—'}
                        </div>
                        {s.closing_note && <div className="text-xs text-muted-foreground mt-1">{s.closing_note}</div>}
                      </td>
                      <td className="py-2 pr-3 text-right">{formatMoney(num(s.opening_cash))}</td>
                      <td className="py-2 pr-3 text-right">{formatMoney(num(s.cash_sales))}</td>
                      <td className="py-2 pr-3 text-right">{formatMoney(num(s.expected_cash))}</td>
                      <td className="py-2 pr-3 text-right">{formatMoney(num(s.counted_cash))}</td>
                      <td className="py-2">
                        <DiffBadge diff={num(s.difference)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={moveKind !== null} onOpenChange={(o) => !o && setMoveKind(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{moveKind === 'in' ? 'Cash in' : 'Cash out'}</DialogTitle>
            <DialogDescription>
              {moveKind === 'in'
                ? 'Cash put into the drawer that is not a sale, e.g. change from the bank.'
                : 'Cash taken out of the drawer, e.g. paying the milk vendor.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="move-amount">Amount (₹)</Label>
              <Input
                id="move-amount"
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                value={moveAmount}
                onChange={(e) => setMoveAmount(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="move-reason">Reason</Label>
              <Input
                id="move-reason"
                value={moveReason}
                maxLength={200}
                onChange={(e) => setMoveReason(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveKind(null)}>
              Cancel
            </Button>
            <Button onClick={handleMovement} disabled={busy || !moveAmount.trim() || !moveReason.trim()}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

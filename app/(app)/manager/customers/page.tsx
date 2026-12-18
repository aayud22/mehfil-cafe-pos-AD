'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Customer, LoyaltyTransaction } from '@/types/database';
import { updateCustomerAction, adjustCustomerPointsAction } from '@/app/actions/customers';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Gift, Loader2, Search, Users } from 'lucide-react';

type SortKey = 'recent' | 'points' | 'spent' | 'visits';

export default function CustomersPage() {
  const supabase = useMemo(() => createClient(), []);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortKey>('recent');
  const [selected, setSelected] = useState<Customer | null>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.from('customers').select('*').limit(1000);
    if (error) toast.error('Could not load customers', { description: error.message });
    setCustomers((data as Customer[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = customers.filter(
      (c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q.replace(/\D/g, '') || q)
    );
    const by: Record<SortKey, (a: Customer, b: Customer) => number> = {
      recent: (a, b) => (b.last_visit_at || b.created_at).localeCompare(a.last_visit_at || a.created_at),
      points: (a, b) => b.points - a.points,
      spent: (a, b) => Number(b.total_spent) - Number(a.total_spent),
      visits: (a, b) => b.visits - a.visits,
    };
    return [...list].sort(by[sort]);
  }, [customers, search, sort]);

  const totalPoints = customers.reduce((s, c) => s + c.points, 0);

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-4">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight md:text-3xl">
          <Gift className="h-6 w-6 text-pink-400" /> Customers & Loyalty
        </h1>
        <p className="text-xs text-muted-foreground md:text-sm">
          Customers are added at billing by phone number. They earn points on every bill.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Card className="border-border bg-card/60 p-4">
          <p className="text-[11px] text-muted-foreground">Customers</p>
          <p className="mt-1 text-lg font-extrabold">{customers.length}</p>
        </Card>
        <Card className="border-border bg-card/60 p-4">
          <p className="text-[11px] text-muted-foreground">Unused points (all customers)</p>
          <p className="mt-1 text-lg font-extrabold">{totalPoints.toLocaleString('en-IN')}</p>
        </Card>
        <Card className="border-border bg-card/60 p-4">
          <p className="text-[11px] text-muted-foreground">Repeat customers (2+ visits)</p>
          <p className="mt-1 text-lg font-extrabold">{customers.filter((c) => c.visits >= 2).length}</p>
        </Card>
      </div>

      <Card className="border-border bg-card/60 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by name or phone"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 pl-9 text-sm"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {(
              [
                ['recent', 'Recent'],
                ['points', 'Points'],
                ['spent', 'Spent'],
                ['visits', 'Visits'],
              ] as const
            ).map(([k, l]) => (
              <Button key={k} size="sm" variant={sort === k ? 'default' : 'outline'} onClick={() => setSort(k)}>
                {l}
              </Button>
            ))}
          </div>
        </div>
      </Card>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading customers...
        </div>
      ) : filtered.length === 0 ? (
        <Card className="flex flex-col items-center justify-center border-dashed p-12 text-center">
          <Users className="h-10 w-10 text-muted-foreground/60" />
          <p className="mt-3 text-sm font-semibold">
            {customers.length === 0 ? 'No customers yet' : 'No customers match your search'}
          </p>
          <p className="text-xs text-muted-foreground">
            {customers.length === 0 ? 'Add a customer phone number while billing to start.' : ''}
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((c) => (
            <button
              key={c.id}
              onClick={() => setSelected(c)}
              className="rounded-xl border border-border bg-card/60 p-4 text-left shadow-sm transition hover:border-primary/40"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{c.name}</p>
                  <p className="text-[11px] text-muted-foreground">{c.phone}</p>
                </div>
                <Badge variant="secondary" className="shrink-0 font-bold">
                  {c.points} pts
                </Badge>
              </div>
              <div className="mt-3 flex justify-between text-[11px] text-muted-foreground">
                <span>{c.visits} visits</span>
                <span>{formatMoney(Number(c.total_spent))} spent</span>
                <span>{c.last_visit_at ? formatDate(c.last_visit_at) : 'No visit yet'}</span>
              </div>
            </button>
          ))}
        </div>
      )}

      <CustomerDialog
        customer={selected}
        onClose={() => setSelected(null)}
        onChanged={async () => {
          await load();
        }}
      />
    </div>
  );
}

function CustomerDialog({
  customer,
  onClose,
  onChanged,
}: {
  customer: Customer | null;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [adjPoints, setAdjPoints] = useState('');
  const [adjNote, setAdjNote] = useState('');
  const [history, setHistory] = useState<LoyaltyTransaction[]>([]);
  const [points, setPoints] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!customer) return;
    setName(customer.name);
    setNotes(customer.notes || '');
    setPoints(customer.points);
    setAdjPoints('');
    setAdjNote('');
    supabase
      .from('loyalty_transactions')
      .select('*')
      .eq('customer_id', customer.id)
      .order('created_at', { ascending: false })
      .limit(50)
      .then(({ data }) => setHistory((data as LoyaltyTransaction[]) || []));
  }, [customer, supabase]);

  if (!customer) return null;

  const saveDetails = async () => {
    setSaving(true);
    const res = await updateCustomerAction(customer.id, { name, notes });
    setSaving(false);
    if (res?.error) return toast.error('Could not save', { description: res.error });
    toast.success('Customer updated');
    await onChanged();
  };

  const adjust = async () => {
    setSaving(true);
    const res = await adjustCustomerPointsAction({
      customer_id: customer.id,
      points: Number(adjPoints),
      note: adjNote,
    });
    setSaving(false);
    if (res?.error) return toast.error('Could not adjust points', { description: res.error });
    toast.success('Points updated');
    setPoints((p) => p + Number(adjPoints));
    setAdjPoints('');
    setAdjNote('');
    const { data } = await supabase
      .from('loyalty_transactions')
      .select('*')
      .eq('customer_id', customer.id)
      .order('created_at', { ascending: false })
      .limit(50);
    setHistory((data as LoyaltyTransaction[]) || []);
    await onChanged();
  };

  const TYPE: Record<LoyaltyTransaction['type'], string> = { earn: 'Earned', redeem: 'Redeemed', adjust: 'Adjusted' };

  return (
    <Dialog open={!!customer} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{customer.name}</DialogTitle>
          <DialogDescription>
            {customer.phone} · {points} points · {customer.visits} visits · {formatMoney(Number(customer.total_spent))} spent
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">Name</Label>
              <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="h-10 text-sm" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Notes</Label>
              <Input
                value={notes}
                maxLength={200}
                placeholder="e.g. likes less sugar"
                onChange={(e) => setNotes(e.target.value)}
                className="h-10 text-sm"
              />
            </div>
          </div>
          <Button size="sm" variant="outline" onClick={saveDetails} disabled={saving}>
            Save details
          </Button>
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          <Label className="text-xs">Adjust points (use minus to remove)</Label>
          <div className="flex gap-2">
            <Input
              type="number"
              step={1}
              placeholder="+50 or -20"
              value={adjPoints}
              onChange={(e) => setAdjPoints(e.target.value)}
              className="h-10 w-28 text-sm"
            />
            <Input
              placeholder="Reason (e.g. birthday bonus)"
              value={adjNote}
              maxLength={120}
              onChange={(e) => setAdjNote(e.target.value)}
              className="h-10 flex-1 text-sm"
            />
            <Button onClick={adjust} disabled={saving || !adjPoints || !adjNote.trim()} className="h-10">
              Apply
            </Button>
          </div>
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Points history</p>
          {history.length === 0 ? (
            <p className="text-xs text-muted-foreground">No points activity yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {history.map((h) => (
                <li key={h.id} className="flex items-center justify-between py-1.5 text-xs">
                  <div>
                    <p className="font-medium">{TYPE[h.type]}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {formatDateTime(h.created_at)}
                      {h.note ? ` · ${h.note}` : ''}
                    </p>
                  </div>
                  <span className={`font-bold ${h.points < 0 ? 'text-destructive' : 'text-emerald-600'}`}>
                    {h.points > 0 ? '+' : ''}
                    {h.points}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

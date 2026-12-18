'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Coupon } from '@/types/database';
import { createCouponAction, updateCouponAction, setCouponActiveAction } from '@/app/actions/coupons';
import { formatDate, formatMoney } from '@/lib/format';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Edit3, Loader2, Plus, TicketPercent } from 'lucide-react';

type Draft = {
  code: string;
  description: string;
  discount_type: 'percent' | 'flat';
  discount_value: string;
  min_bill: string;
  max_discount: string;
  valid_from: string;
  valid_to: string;
  usage_limit: string;
  is_active: boolean;
};

const EMPTY: Draft = {
  code: '',
  description: '',
  discount_type: 'percent',
  discount_value: '',
  min_bill: '0',
  max_discount: '',
  valid_from: '',
  valid_to: '',
  usage_limit: '',
  is_active: true,
};

function todayIST() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function couponStatus(c: Coupon): { label: string; cls: string } {
  const today = todayIST();
  if (!c.is_active) return { label: 'Off', cls: 'bg-muted text-muted-foreground' };
  if (c.valid_to && today > c.valid_to) return { label: 'Expired', cls: 'bg-rose-500/20 text-rose-300' };
  if (c.valid_from && today < c.valid_from) return { label: 'Starts later', cls: 'bg-sky-500/20 text-sky-300' };
  if (c.usage_limit && c.used_count >= c.usage_limit) return { label: 'Used up', cls: 'bg-amber-500/20 text-amber-300' };
  return { label: 'Active', cls: 'bg-emerald-500/20 text-emerald-300' };
}

export default function CouponsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.from('coupons').select('*').order('created_at', { ascending: false });
    if (error) toast.error('Could not load coupons', { description: error.message });
    setCoupons((data as Coupon[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openNew = () => {
    setEditing(null);
    setDraft(EMPTY);
    setOpen(true);
  };

  const openEdit = (c: Coupon) => {
    setEditing(c);
    setDraft({
      code: c.code,
      description: c.description || '',
      discount_type: c.discount_type,
      discount_value: String(Number(c.discount_value)),
      min_bill: String(Number(c.min_bill)),
      max_discount: c.max_discount ? String(Number(c.max_discount)) : '',
      valid_from: c.valid_from || '',
      valid_to: c.valid_to || '',
      usage_limit: c.usage_limit ? String(c.usage_limit) : '',
      is_active: c.is_active,
    });
    setOpen(true);
  };

  const save = async () => {
    const input = {
      code: draft.code,
      description: draft.description || null,
      discount_type: draft.discount_type,
      discount_value: Number(draft.discount_value),
      min_bill: Number(draft.min_bill || 0),
      max_discount: draft.max_discount ? Number(draft.max_discount) : null,
      valid_from: draft.valid_from || null,
      valid_to: draft.valid_to || null,
      usage_limit: draft.usage_limit ? Number(draft.usage_limit) : null,
      is_active: draft.is_active,
    };
    setSaving(true);
    const res = editing ? await updateCouponAction(editing.id, input) : await createCouponAction(input);
    setSaving(false);
    if (res?.error) {
      toast.error('Could not save coupon', { description: res.error });
      return;
    }
    toast.success(editing ? 'Coupon updated' : 'Coupon created');
    setOpen(false);
    load();
  };

  const toggle = async (c: Coupon) => {
    const res = await setCouponActiveAction(c.id, !c.is_active);
    if (res?.error) {
      toast.error('Could not update coupon', { description: res.error });
      return;
    }
    load();
  };

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border pb-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-foreground flex items-center gap-2">
            <TicketPercent className="h-7 w-7 text-primary" /> Coupons
          </h1>
          <p className="text-xs md:text-sm text-muted-foreground">
            Make discount codes. The cashier types the code while billing.
          </p>
        </div>
        <Button onClick={openNew} className="h-11 gap-2 font-semibold">
          <Plus className="h-4 w-4" /> New Coupon
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading coupons...</p>
      ) : coupons.length === 0 ? (
        <Card className="flex flex-col items-center justify-center border-dashed py-16 text-center">
          <TicketPercent className="h-12 w-12 text-muted-foreground/60" />
          <h3 className="mt-4 text-base font-semibold">No coupons yet</h3>
          <p className="mt-1 text-xs text-muted-foreground">Create one, for example WELCOME10 for 10% off.</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {coupons.map((c) => {
            const st = couponStatus(c);
            return (
              <Card key={c.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-lg font-black text-primary">{c.code}</p>
                    {c.description && <p className="text-xs text-muted-foreground">{c.description}</p>}
                  </div>
                  <Badge className={`text-[10px] font-bold border-0 ${st.cls}`}>{st.label}</Badge>
                </div>
                <div className="text-sm font-bold">
                  {c.discount_type === 'percent'
                    ? `${Number(c.discount_value)}% off${c.max_discount ? ` (max ${formatMoney(c.max_discount)})` : ''}`
                    : `${formatMoney(c.discount_value)} off`}
                </div>
                <div className="space-y-0.5 text-xs text-muted-foreground">
                  {Number(c.min_bill) > 0 && <p>Minimum bill {formatMoney(c.min_bill)}</p>}
                  {(c.valid_from || c.valid_to) && (
                    <p>
                      {c.valid_from ? formatDate(c.valid_from) : 'Any time'} to{' '}
                      {c.valid_to ? formatDate(c.valid_to) : 'no end'}
                    </p>
                  )}
                  <p>
                    Used {c.used_count}
                    {c.usage_limit ? ` of ${c.usage_limit}` : ' times'}
                  </p>
                </div>
                <div className="flex items-center justify-between border-t border-border pt-3">
                  <label className="flex items-center gap-2 text-xs">
                    <Switch checked={c.is_active} onCheckedChange={() => toggle(c)} />
                    {c.is_active ? 'On' : 'Off'}
                  </label>
                  <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs" onClick={() => openEdit(c)}>
                    <Edit3 className="h-3.5 w-3.5" /> Edit
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing.code}` : 'New Coupon'}</DialogTitle>
            <DialogDescription>Leave a field empty when you don&apos;t need that limit.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 space-y-1">
              <Label className="text-xs">Code</Label>
              <Input
                value={draft.code}
                onChange={(e) => set({ code: e.target.value.toUpperCase().replace(/\s/g, '') })}
                placeholder="WELCOME10"
                maxLength={20}
                className="font-mono font-bold uppercase"
              />
            </div>
            <div className="col-span-2 space-y-1">
              <Label className="text-xs">Description (optional)</Label>
              <Input
                value={draft.description}
                onChange={(e) => set({ description: e.target.value })}
                placeholder="10% off for new customers"
                maxLength={120}
              />
            </div>
            <div className="col-span-2 grid grid-cols-2 gap-2">
              {(['percent', 'flat'] as const).map((t) => (
                <Button
                  key={t}
                  type="button"
                  variant={draft.discount_type === t ? 'default' : 'outline'}
                  onClick={() => set({ discount_type: t })}
                  className="h-10 text-xs font-bold"
                >
                  {t === 'percent' ? 'Percent %' : 'Flat ₹'}
                </Button>
              ))}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{draft.discount_type === 'percent' ? 'Discount %' : 'Discount ₹'}</Label>
              <Input type="number" min="0" value={draft.discount_value} onChange={(e) => set({ discount_value: e.target.value })} />
            </div>
            {draft.discount_type === 'percent' ? (
              <div className="space-y-1">
                <Label className="text-xs">Max discount ₹</Label>
                <Input type="number" min="0" value={draft.max_discount} onChange={(e) => set({ max_discount: e.target.value })} placeholder="No cap" />
              </div>
            ) : (
              <div />
            )}
            <div className="space-y-1">
              <Label className="text-xs">Minimum bill ₹</Label>
              <Input type="number" min="0" value={draft.min_bill} onChange={(e) => set({ min_bill: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Max uses</Label>
              <Input type="number" min="1" value={draft.usage_limit} onChange={(e) => set({ usage_limit: e.target.value })} placeholder="Unlimited" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Valid from</Label>
              <Input type="date" value={draft.valid_from} onChange={(e) => set({ valid_from: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Valid to</Label>
              <Input type="date" value={draft.valid_to} onChange={(e) => set({ valid_to: e.target.value })} />
            </div>
            <label className="col-span-2 flex items-center gap-2 text-sm">
              <Switch checked={draft.is_active} onCheckedChange={(v) => set({ is_active: v })} /> Coupon is on
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving || !draft.code || !draft.discount_value}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : editing ? 'Save' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

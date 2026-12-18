'use client';

import { useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { AppSettings, Customer } from '@/types/database';
import { formatMoney } from '@/lib/format';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Gift, Loader2, Search, UserPlus, X } from 'lucide-react';

export interface LoyaltySelection {
  customer: Customer | null;
  redeemPoints: number;
}

export const EMPTY_LOYALTY: LoyaltySelection = { customer: null, redeemPoints: 0 };

/** Rupee value of points, using the same rounding as the database. */
export const pointsValue = (points: number, settings: AppSettings | null) =>
  Math.round(points * Number(settings?.loyalty_point_value ?? 1) * 100) / 100;

interface Props {
  settings: AppSettings | null;
  /** Item subtotal of what is being billed now. */
  subtotal: number;
  /** Subtotal minus discount (points are earned on this). */
  netAmount: number;
  /** A manual discount is applied, so points cannot be redeemed. */
  manualDiscountActive: boolean;
  value: LoyaltySelection;
  onChange: (next: LoyaltySelection) => void;
  disabled?: boolean;
}

/** Attach a customer (by phone) to the bill, show their points, and optionally redeem points. */
export function CustomerLoyaltyPanel({
  settings,
  subtotal,
  netAmount,
  manualDiscountActive,
  value,
  onChange,
  disabled,
}: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [needsName, setNeedsName] = useState(false);
  const [busy, setBusy] = useState(false);
  const [redeemInput, setRedeemInput] = useState('');

  const enabled = settings?.loyalty_enabled ?? true;
  const minRedeem = Number(settings?.loyalty_min_redeem_points ?? 50);
  const maxPct = Number(settings?.loyalty_max_redeem_percent ?? 50);
  const pointValue = Number(settings?.loyalty_point_value ?? 1);
  const per100 = Number(settings?.loyalty_points_per_100 ?? 5);

  const customer = value.customer;
  const maxByBill = pointValue > 0 ? Math.floor((subtotal * maxPct) / 100 / pointValue) : 0;
  const maxRedeemable = customer ? Math.max(0, Math.min(customer.points, maxByBill)) : 0;
  const canRedeem = enabled && !!customer && !manualDiscountActive && maxRedeemable >= minRedeem;
  const earnPreview = customer && enabled ? Math.floor((Math.max(0, netAmount) * per100) / 100) : 0;

  const lookup = async (withName: boolean) => {
    const digits = phone.replace(/\D/g, '').slice(-10);
    if (digits.length !== 10) {
      toast.error('Enter a 10 digit phone number');
      return;
    }
    if (withName && !name.trim()) {
      toast.error('Enter the customer name');
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.rpc('upsert_customer', {
      p_phone: digits,
      p_name: withName ? name.trim() : null,
    });
    setBusy(false);
    if (error) {
      toast.error('Could not find customer', { description: error.message });
      return;
    }
    const row = data as Customer | null;
    if (!row || !row.id) {
      setNeedsName(true);
      return;
    }
    setNeedsName(false);
    setName('');
    setRedeemInput('');
    onChange({ customer: row, redeemPoints: 0 });
    if (withName) toast.success(`Customer ${row.name} saved`);
  };

  const clear = () => {
    setPhone('');
    setName('');
    setNeedsName(false);
    setRedeemInput('');
    onChange(EMPTY_LOYALTY);
  };

  const applyRedeem = (raw: string) => {
    setRedeemInput(raw);
    const n = Math.floor(Number(raw) || 0);
    if (!raw || n <= 0) {
      onChange({ customer, redeemPoints: 0 });
      return;
    }
    onChange({ customer, redeemPoints: Math.min(n, maxRedeemable) });
  };

  const redeemTooLow = value.redeemPoints > 0 && value.redeemPoints < minRedeem;

  return (
    <Card className="border-border shadow-md">
      <CardHeader className="pb-3 border-b border-border">
        <CardTitle className="text-base flex items-center gap-2">
          <Gift className="h-4 w-4 text-pink-400" /> Customer & Loyalty
          <span className="ml-1 text-xs font-normal text-muted-foreground">(optional)</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-4 space-y-3">
        {!customer ? (
          <>
            <div className="flex gap-2">
              <Input
                type="tel"
                inputMode="numeric"
                placeholder="Customer phone (10 digits)"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setNeedsName(false);
                }}
                onKeyDown={(e) => e.key === 'Enter' && lookup(false)}
                className="h-10 text-sm"
                disabled={disabled || busy}
              />
              <Button variant="outline" className="h-10 gap-1.5" onClick={() => lookup(false)} disabled={disabled || busy}>
                {busy && !needsName ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                Find
              </Button>
            </div>
            {needsName && (
              <div className="space-y-2 rounded-lg border border-dashed border-border p-3">
                <p className="text-xs text-muted-foreground">New customer. Add their name to save them.</p>
                <div className="flex gap-2">
                  <Input
                    placeholder="Customer name"
                    value={name}
                    maxLength={60}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && lookup(true)}
                    className="h-10 text-sm"
                    disabled={disabled || busy}
                  />
                  <Button className="h-10 gap-1.5" onClick={() => lookup(true)} disabled={disabled || busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                    Save
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{customer.name}</p>
                <p className="text-[11px] text-muted-foreground">
                  {customer.phone} · {customer.visits} visit{customer.visits === 1 ? '' : 's'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="text-xs font-bold">
                  {customer.points} pts
                </Badge>
                <Button size="icon" variant="ghost" className="h-8 w-8" onClick={clear} disabled={disabled} title="Remove customer">
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {enabled && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={maxRedeemable}
                    step={1}
                    placeholder={canRedeem ? `Redeem points (max ${maxRedeemable})` : 'Redeem points'}
                    value={redeemInput}
                    onChange={(e) => applyRedeem(e.target.value)}
                    className="h-10 text-sm"
                    disabled={disabled || !canRedeem}
                  />
                  <Button
                    variant="outline"
                    className="h-10 shrink-0"
                    disabled={disabled || !canRedeem}
                    onClick={() => applyRedeem(String(maxRedeemable))}
                  >
                    Use max
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {manualDiscountActive
                    ? 'Remove the manual discount to redeem points.'
                    : customer.points < minRedeem
                      ? `Needs at least ${minRedeem} points to redeem.`
                      : maxRedeemable < minRedeem
                        ? `This bill is too small to redeem (max ${maxPct}% of the bill).`
                        : value.redeemPoints > 0
                          ? `${value.redeemPoints} points = ${formatMoney(pointsValue(value.redeemPoints, settings))} off`
                          : `1 point = ${formatMoney(pointValue)} · up to ${maxPct}% of the bill`}
                </p>
                {redeemTooLow && (
                  <p className="text-[11px] text-destructive">Minimum {minRedeem} points to redeem.</p>
                )}
                <p className="text-[11px] font-medium text-emerald-600">
                  Will earn about {earnPreview} points on this bill.
                </p>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

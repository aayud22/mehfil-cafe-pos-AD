'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { formatMoney } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, TicketPercent, X } from 'lucide-react';

export interface AppliedCoupon {
  code: string;
  discount: number;
  description?: string | null;
}

interface CouponInputProps {
  subtotal: number;
  value: AppliedCoupon | null;
  onChange: (coupon: AppliedCoupon | null) => void;
  disabled?: boolean;
  disabledReason?: string;
}

// Cashier types a coupon code; the server checks it and returns the discount.
export function CouponInput({ subtotal, value, onChange, disabled, disabledReason }: CouponInputProps) {
  const supabase = createClient();
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = async (raw: string, sub: number) => {
    setChecking(true);
    setError(null);
    const { data, error: rpcError } = await supabase.rpc('check_coupon', {
      p_code: raw.trim(),
      p_subtotal: sub,
    });
    setChecking(false);
    if (rpcError) {
      setError(rpcError.message);
      onChange(null);
      return;
    }
    const d = data as { code: string; discount: number; description: string | null };
    onChange({ code: d.code, discount: Number(d.discount), description: d.description });
  };

  // The discount can change when the bill changes (for example in split bill)
  useEffect(() => {
    if (value && subtotal > 0) {
      check(value.code, subtotal);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal]);

  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground uppercase tracking-wider font-semibold flex items-center gap-1">
        <TicketPercent className="h-3.5 w-3.5" /> Coupon Code
      </Label>
      {value ? (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2">
          <div className="text-xs">
            <p className="font-bold text-emerald-400">
              {value.code} applied: -{formatMoney(value.discount)}
            </p>
            {value.description && <p className="text-muted-foreground">{value.description}</p>}
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            onClick={() => {
              onChange(null);
              setCode('');
            }}
            aria-label="Remove coupon"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <div className="flex gap-2">
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder={disabled && disabledReason ? disabledReason : 'e.g. WELCOME10'}
            maxLength={20}
            disabled={disabled || checking}
            className="h-11 text-sm font-bold uppercase"
          />
          <Button
            type="button"
            variant="outline"
            disabled={disabled || checking || code.trim().length < 3 || subtotal <= 0}
            onClick={() => check(code, subtotal)}
            className="h-11 px-4 text-xs font-bold"
          >
            {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Apply'}
          </Button>
        </div>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

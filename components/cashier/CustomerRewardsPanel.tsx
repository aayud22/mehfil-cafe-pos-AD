'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Customer, StampCard } from '@/types/database';
import { formatMoney } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Coffee, Loader2, Wallet } from 'lucide-react';
import { toast } from 'sonner';

export interface RewardSelection {
  /** Rupees of saved cashback used on this bill */
  useCashback: number;
  /** Stamp card whose free item is used on this bill */
  stampCardId: string | null;
  /** Discount the selection gives (for the preview) */
  discount: number;
}

export const EMPTY_REWARD: RewardSelection = { useCashback: 0, stampCardId: null, discount: 0 };

interface Props {
  customer: Customer | null;
  subtotal: number;
  tableId: string | null;
  orderId: string | null;
  itemIds: string[] | null;
  /** Another discount (manual, coupon or points) is in use */
  otherDiscountActive: boolean;
  value: RewardSelection;
  onChange: (next: RewardSelection) => void;
  disabled?: boolean;
}

/** Cashback wallet and Buy N Get 1 Free stamp cards for the attached customer. */
export function CustomerRewardsPanel({
  customer,
  subtotal,
  tableId,
  orderId,
  itemIds,
  otherDiscountActive,
  value,
  onChange,
  disabled,
}: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [cards, setCards] = useState<StampCard[]>([]);
  const [stamps, setStamps] = useState<Record<string, number>>({});
  const [busyCard, setBusyCard] = useState<string | null>(null);

  useEffect(() => {
    if (!customer) {
      setStamps({});
      return;
    }
    (async () => {
      const [cardRes, stampRes] = await Promise.all([
        supabase.from('stamp_cards').select('*').eq('is_active', true).order('name'),
        supabase.from('customer_stamps').select('card_id, stamps').eq('customer_id', customer.id),
      ]);
      setCards((cardRes.data as StampCard[]) || []);
      setStamps(
        Object.fromEntries(((stampRes.data as { card_id: string; stamps: number }[]) || []).map((r) => [r.card_id, r.stamps]))
      );
    })();
  }, [customer, supabase]);

  // Clear the reward if the customer changes
  useEffect(() => {
    if (!customer && (value.useCashback > 0 || value.stampCardId)) onChange(EMPTY_REWARD);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer]);

  if (!customer) return null;

  const balance = Number(customer.cashback_balance || 0);
  const cashbackToUse = Math.min(balance, subtotal);
  const active = value.useCashback > 0 || Boolean(value.stampCardId);
  const blocked = disabled || (otherDiscountActive && !active);

  const useFreeItem = async (card: StampCard) => {
    setBusyCard(card.id);
    const { data, error } = await supabase.rpc('stamp_reward_value', {
      p_card_id: card.id,
      p_table_id: tableId,
      p_order_id: orderId,
      p_item_ids: itemIds,
    });
    setBusyCard(null);
    if (error) {
      toast.error('Could not check the free item', { description: error.message });
      return;
    }
    const amount = Number(data || 0);
    if (amount <= 0) {
      toast.error(`No ${card.name} item is on this bill`);
      return;
    }
    onChange({ useCashback: 0, stampCardId: card.id, discount: amount });
  };

  if (balance <= 0 && cards.length === 0) return null;

  return (
    <Card className="border-border">
      <CardContent className="space-y-3 pt-4">
        {balance > 0 && (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm">
              <Wallet className="h-4 w-4 text-emerald-400" />
              <span>
                Cashback wallet: <span className="font-bold">{formatMoney(balance)}</span>
              </span>
            </div>
            {value.useCashback > 0 ? (
              <Button size="sm" variant="outline" disabled={disabled} onClick={() => onChange(EMPTY_REWARD)} className="h-9 text-xs">
                Remove ({formatMoney(value.useCashback)})
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={blocked || cashbackToUse <= 0}
                onClick={() => onChange({ useCashback: cashbackToUse, stampCardId: null, discount: cashbackToUse })}
                className="h-9 text-xs"
              >
                Use {formatMoney(cashbackToUse)}
              </Button>
            )}
          </div>
        )}

        {cards.map((card) => {
          const have = stamps[card.id] || 0;
          const ready = have >= card.stamps_needed;
          const using = value.stampCardId === card.id;
          return (
            <div key={card.id} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm">
                <Coffee className="h-4 w-4 text-amber-400" />
                <span>
                  {card.name}:{' '}
                  <span className="font-bold">
                    {Math.min(have, card.stamps_needed)}/{card.stamps_needed}
                  </span>
                  {ready && <span className="ml-1 text-emerald-400">1 free item ready</span>}
                </span>
              </div>
              {using ? (
                <Button size="sm" variant="outline" disabled={disabled} onClick={() => onChange(EMPTY_REWARD)} className="h-9 text-xs">
                  Remove (-{formatMoney(value.discount)})
                </Button>
              ) : (
                ready && (
                  <Button
                    size="sm"
                    disabled={blocked || busyCard === card.id}
                    onClick={() => useFreeItem(card)}
                    className="h-9 text-xs"
                  >
                    {busyCard === card.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Use free item'}
                  </Button>
                )
              )}
            </div>
          );
        })}
        {otherDiscountActive && !active && (
          <p className="text-[11px] text-muted-foreground">Remove the other discount to use cashback or a free item.</p>
        )}
      </CardContent>
    </Card>
  );
}

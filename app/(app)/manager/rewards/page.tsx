'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { MenuCategory, StampCard } from '@/types/database';
import { saveCashbackSettingsAction, saveStampCardAction } from '@/app/actions/rewards';
import { formatMoney } from '@/lib/format';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Coffee, Edit3, Loader2, Plus, Sparkles, Wallet } from 'lucide-react';

type CardDraft = {
  name: string;
  category_ids: string[];
  stamps_needed: string;
  max_reward_value: string;
  is_active: boolean;
};

const EMPTY_CARD: CardDraft = { name: '', category_ids: [], stamps_needed: '5', max_reward_value: '', is_active: true };

export default function RewardsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [cards, setCards] = useState<StampCard[]>([]);
  const [percent, setPercent] = useState('0');
  const [minBill, setMinBill] = useState('0');
  const [savingCashback, setSavingCashback] = useState(false);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<CardDraft>(EMPTY_CARD);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const [catRes, cardRes, setRes] = await Promise.all([
      supabase.from('menu_categories').select('*').order('sort_order'),
      supabase.from('stamp_cards').select('*').order('created_at'),
      supabase.from('app_settings').select('cashback_percent, cashback_min_bill').eq('id', 1).single(),
    ]);
    setCategories((catRes.data as MenuCategory[]) || []);
    setCards((cardRes.data as StampCard[]) || []);
    const s = setRes.data as { cashback_percent?: number; cashback_min_bill?: number } | null;
    setPercent(String(Number(s?.cashback_percent ?? 0)));
    setMinBill(String(Number(s?.cashback_min_bill ?? 0)));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveCashback = async () => {
    setSavingCashback(true);
    const res = await saveCashbackSettingsAction(Number(percent || 0), Number(minBill || 0));
    setSavingCashback(false);
    if (res?.error) {
      toast.error('Could not save cashback', { description: res.error });
      return;
    }
    toast.success(Number(percent) > 0 ? `Cashback set to ${percent}%` : 'Cashback is off');
  };

  const catName = (id: string) => categories.find((c) => c.id === id)?.name || 'Deleted category';

  const openCard = (card: StampCard | null) => {
    setEditingId(card?.id ?? null);
    setDraft(
      card
        ? {
            name: card.name,
            category_ids: card.category_ids,
            stamps_needed: String(card.stamps_needed),
            max_reward_value: card.max_reward_value ? String(Number(card.max_reward_value)) : '',
            is_active: card.is_active,
          }
        : EMPTY_CARD
    );
    setOpen(true);
  };

  const saveCard = async () => {
    setSaving(true);
    const res = await saveStampCardAction(editingId, {
      name: draft.name,
      category_ids: draft.category_ids,
      stamps_needed: Number(draft.stamps_needed),
      max_reward_value: draft.max_reward_value ? Number(draft.max_reward_value) : null,
      is_active: draft.is_active,
    });
    setSaving(false);
    if (res?.error) {
      toast.error('Could not save card', { description: res.error });
      return;
    }
    toast.success('Stamp card saved');
    setOpen(false);
    load();
  };

  const toggleCard = async (card: StampCard) => {
    const res = await saveStampCardAction(card.id, { ...card, is_active: !card.is_active });
    if (res?.error) toast.error('Could not update', { description: res.error });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-4">
        <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-foreground flex items-center gap-2">
          <Sparkles className="h-7 w-7 text-primary" /> Rewards
        </h1>
        <p className="text-xs md:text-sm text-muted-foreground">
          Cashback and Buy N Get 1 Free cards for customers saved on the bill (by phone number).
        </p>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Wallet className="h-4 w-4 text-emerald-400" /> Cashback
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            A percent of each bill goes into the customer&apos;s wallet. Next time the cashier can use it as a discount.
            Set 0 to turn cashback off.
          </p>
          <div className="grid grid-cols-2 gap-3 sm:max-w-md">
            <div className="space-y-1">
              <Label className="text-xs">Cashback %</Label>
              <Input type="number" min="0" max="50" step="0.5" value={percent} onChange={(e) => setPercent(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Minimum bill ₹</Label>
              <Input type="number" min="0" value={minBill} onChange={(e) => setMinBill(e.target.value)} />
            </div>
          </div>
          <Button onClick={saveCashback} disabled={savingCashback} className="h-10">
            {savingCashback ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save cashback'}
          </Button>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <Coffee className="h-5 w-5 text-amber-400" /> Stamp cards (Buy N Get 1 Free)
        </h2>
        <Button onClick={() => openCard(null)} className="h-10 gap-2">
          <Plus className="h-4 w-4" /> New card
        </Button>
      </div>

      {cards.length === 0 ? (
        <Card className="border-dashed p-8 text-center text-sm text-muted-foreground">
          No stamp cards yet. Example: &quot;Coffee Card&quot; on Hot Coffee, 5 stamps, 6th coffee free.
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {cards.map((card) => (
            <Card key={card.id} className={`p-4 space-y-2 ${card.is_active ? '' : 'opacity-60'}`}>
              <div className="flex items-start justify-between">
                <p className="text-lg font-black">{card.name}</p>
                <Badge className="border-0 bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                  BUY {card.stamps_needed} GET 1 FREE
                </Badge>
              </div>
              <p className="text-xs">{card.category_ids.map(catName).join(', ')}</p>
              <p className="text-xs text-muted-foreground">
                Free item: the costliest one on the bill
                {card.max_reward_value ? `, up to ${formatMoney(card.max_reward_value)}` : ''}
              </p>
              <div className="flex items-center justify-between border-t border-border pt-2">
                <label className="flex items-center gap-2 text-xs">
                  <Switch checked={card.is_active} onCheckedChange={() => toggleCard(card)} />
                  {card.is_active ? 'On' : 'Off'}
                </label>
                <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs" onClick={() => openCard(card)}>
                  <Edit3 className="h-3.5 w-3.5" /> Edit
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingId ? 'Edit stamp card' : 'New stamp card'}</DialogTitle>
            <DialogDescription>
              Every item bought from these categories gives one stamp. When the customer has enough stamps, the
              cashier can give one item free.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <Label className="text-xs">Name</Label>
              <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Coffee Card" maxLength={40} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Categories</Label>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((c) => {
                  const on = draft.category_ids.includes(c.id);
                  return (
                    <Button
                      key={c.id}
                      type="button"
                      size="sm"
                      variant={on ? 'default' : 'outline'}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          category_ids: on ? draft.category_ids.filter((x) => x !== c.id) : [...draft.category_ids, c.id],
                        })
                      }
                      className="h-9 text-xs"
                    >
                      {c.name}
                    </Button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Stamps for 1 free</Label>
                <Input type="number" min="2" max="20" value={draft.stamps_needed} onChange={(e) => setDraft({ ...draft, stamps_needed: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Free item up to ₹ (optional)</Label>
                <Input type="number" min="1" value={draft.max_reward_value} onChange={(e) => setDraft({ ...draft, max_reward_value: e.target.value })} placeholder="No limit" />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={draft.is_active} onCheckedChange={(v) => setDraft({ ...draft, is_active: v })} /> On
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={saveCard} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

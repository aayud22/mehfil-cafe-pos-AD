'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { MenuItem } from '@/types/database';
import { setComboItemsAction } from '@/app/actions/combos';
import { formatMoney } from '@/lib/format';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, Plus, Trash2 } from 'lucide-react';

type DraftLine = { item_id: string; quantity: string };

interface ComboDialogProps {
  item: MenuItem | null;
  menuItems: MenuItem[];
  onClose: () => void;
  onSaved?: () => void;
}

// Pick which menu items make up a combo (for example Cappuccino + Veg Sandwich).
export function ComboDialog({ item, menuItems, onClose, onSaved }: ComboDialogProps) {
  const supabase = useMemo(() => createClient(), []);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!item) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from('menu_item_combo_items')
        .select('item_id, quantity')
        .eq('combo_id', item.id);
      if (cancelled) return;
      if (error) toast.error('Could not load combo', { description: error.message });
      setLines(
        ((data as { item_id: string; quantity: number }[]) || []).map((l) => ({
          item_id: l.item_id,
          quantity: String(l.quantity),
        }))
      );
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [item, supabase]);

  const choices = menuItems.filter((m) => item && m.id !== item.id && !m.is_combo);
  const byId = new Map(menuItems.map((m) => [m.id, m]));
  const separatePrice = lines.reduce((sum, l) => {
    const m = byId.get(l.item_id);
    return m ? sum + Number(m.price) * (parseInt(l.quantity) || 0) : sum;
  }, 0);

  const updateLine = (idx: number, patch: Partial<DraftLine>) =>
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  const handleSave = async () => {
    if (!item) return;
    const payload = lines
      .filter((l) => l.item_id)
      .map((l) => ({ item_id: l.item_id, quantity: parseInt(l.quantity) || 0 }));
    if (payload.some((l) => l.quantity < 1)) {
      toast.error('Every item needs a quantity of at least 1');
      return;
    }
    setSaving(true);
    const res = await setComboItemsAction(item.id, payload);
    setSaving(false);
    if (res?.error) {
      toast.error('Could not save combo', { description: res.error });
      return;
    }
    toast.success(payload.length ? `${item.name} is now a combo.` : `${item.name} is no longer a combo.`);
    onSaved?.();
    onClose();
  };

  return (
    <Dialog open={!!item} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Combo: {item?.name}</DialogTitle>
          <DialogDescription>
            Pick the items inside this combo. The combo is sold at its own menu price, the kitchen
            sees what is inside, and stock is reduced using each item&apos;s recipe.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading combo...
          </div>
        ) : (
          <div className="space-y-3">
            {lines.length === 0 && (
              <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                Not a combo yet. Add at least one item to make it a combo.
              </p>
            )}
            {lines.map((line, idx) => {
              const taken = new Set(lines.map((l, i) => (i === idx ? '' : l.item_id)));
              return (
                <div key={idx} className="flex items-center gap-2">
                  <Select value={line.item_id} onValueChange={(v) => updateLine(idx, { item_id: v })}>
                    <SelectTrigger className="h-10 flex-1 text-xs">
                      <SelectValue placeholder="Pick menu item" />
                    </SelectTrigger>
                    <SelectContent>
                      {choices
                        .filter((m) => !taken.has(m.id))
                        .map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.name} ({formatMoney(m.price)})
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    step="1"
                    value={line.quantity}
                    onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                    className="h-10 w-20 text-xs"
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-10 w-10 text-muted-foreground hover:text-destructive"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    title="Remove item"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => setLines((prev) => [...prev, { item_id: '', quantity: '1' }])}
            >
              <Plus className="h-3.5 w-3.5" /> Add item
            </Button>
            {lines.length > 0 && item && (
              <div className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2 text-xs">
                <span className="text-muted-foreground">Price if bought separately</span>
                <span className="font-semibold">
                  {formatMoney(separatePrice)}
                  {separatePrice > Number(item.price) && (
                    <span className="ml-1 font-normal text-emerald-400">
                      (customer saves {formatMoney(separatePrice - Number(item.price))})
                    </span>
                  )}
                </span>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving || loading}>
            {saving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...
              </>
            ) : (
              'Save Combo'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

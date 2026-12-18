'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { InventoryItem, MenuItem, MenuItemRecipeLine } from '@/types/database';
import { setMenuItemRecipeAction } from '@/app/actions/recipes';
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

type DraftLine = { inventory_item_id: string; quantity: string };

interface RecipeDialogProps {
  item: MenuItem | null;
  onClose: () => void;
  onSaved?: () => void;
}

export function RecipeDialog({ item, onClose, onSaved }: RecipeDialogProps) {
  const supabase = useMemo(() => createClient(), []);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!item) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      const [invRes, recipeRes] = await Promise.all([
        supabase.from('inventory_items').select('*').order('name'),
        supabase
          .from('menu_item_recipes')
          .select('menu_item_id, inventory_item_id, quantity')
          .eq('menu_item_id', item.id),
      ]);
      if (cancelled) return;
      if (invRes.error || recipeRes.error) {
        toast.error('Could not load recipe', {
          description: invRes.error?.message || recipeRes.error?.message,
        });
      }
      setInventory((invRes.data as InventoryItem[]) || []);
      setLines(
        ((recipeRes.data as MenuItemRecipeLine[]) || []).map((l) => ({
          inventory_item_id: l.inventory_item_id,
          quantity: String(Number(l.quantity)),
        }))
      );
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [item, supabase]);

  const inventoryById = useMemo(
    () => new Map(inventory.map((i) => [i.id, i])),
    [inventory]
  );

  const costPerServing = lines.reduce((sum, l) => {
    const inv = inventoryById.get(l.inventory_item_id);
    const qty = Number(l.quantity);
    if (!inv || !Number.isFinite(qty)) return sum;
    return sum + qty * Number(inv.cost_per_unit || 0);
  }, 0);

  const updateLine = (idx: number, patch: Partial<DraftLine>) =>
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  const handleSave = async () => {
    if (!item) return;
    const payload = lines
      .filter((l) => l.inventory_item_id)
      .map((l) => ({ inventory_item_id: l.inventory_item_id, quantity: Number(l.quantity) }));

    if (payload.some((l) => !Number.isFinite(l.quantity) || l.quantity <= 0)) {
      toast.error('Every ingredient needs a quantity greater than 0');
      return;
    }

    setSaving(true);
    const res = await setMenuItemRecipeAction(item.id, payload);
    setSaving(false);
    if (res?.error) {
      toast.error('Could not save recipe', { description: res.error });
      return;
    }
    toast.success(
      payload.length
        ? `Recipe saved for ${item.name}. Stock will now reduce automatically.`
        : `Recipe cleared for ${item.name}.`
    );
    onSaved?.();
    onClose();
  };

  return (
    <Dialog open={!!item} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Recipe: {item?.name}</DialogTitle>
          <DialogDescription>
            How much stock does one serving use? Every time this item is ordered, these amounts are
            deducted from stock automatically.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading recipe...
          </div>
        ) : inventory.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">
            Add items on the Stock page first, then link them here.
          </p>
        ) : (
          <div className="space-y-3">
            {lines.length === 0 && (
              <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                No ingredients yet. Stock will not change when this item is ordered.
              </p>
            )}

            {lines.map((line, idx) => {
              const inv = inventoryById.get(line.inventory_item_id);
              const takenIds = new Set(lines.map((l, i) => (i === idx ? '' : l.inventory_item_id)));
              return (
                <div key={idx} className="flex items-center gap-2">
                  <Select
                    value={line.inventory_item_id}
                    onValueChange={(v) => updateLine(idx, { inventory_item_id: v })}
                  >
                    <SelectTrigger className="h-10 flex-1 text-xs">
                      <SelectValue placeholder="Pick ingredient" />
                    </SelectTrigger>
                    <SelectContent>
                      {inventory
                        .filter((i) => !takenIds.has(i.id))
                        .map((i) => (
                          <SelectItem key={i.id} value={i.id}>
                            {i.name} ({i.unit})
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <div className="relative w-32">
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.001"
                      min="0"
                      placeholder="0.2"
                      value={line.quantity}
                      onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                      className="h-10 pr-12 text-xs"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">
                      {inv?.unit || ''}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-10 w-10 text-muted-foreground hover:text-destructive"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    title="Remove ingredient"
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
              disabled={lines.length >= inventory.length}
              onClick={() => setLines((prev) => [...prev, { inventory_item_id: '', quantity: '' }])}
            >
              <Plus className="h-3.5 w-3.5" /> Add ingredient
            </Button>

            <p className="text-[11px] text-muted-foreground">
              Tip: use the stock unit. 200 ml milk in litres is 0.2, and 18 g coffee in kg is 0.018.
            </p>

            {lines.length > 0 && (
              <div className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2 text-xs">
                <span className="text-muted-foreground">Ingredient cost per serving</span>
                <span className="font-semibold">
                  {formatMoney(costPerServing)}
                  {item?.price ? (
                    <span className="ml-1 font-normal text-muted-foreground">
                      ({Math.round((costPerServing / Number(item.price)) * 100)}% of price)
                    </span>
                  ) : null}
                </span>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving || loading || inventory.length === 0}>
            {saving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...
              </>
            ) : (
              'Save Recipe'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

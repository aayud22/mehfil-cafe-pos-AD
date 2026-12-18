'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { MenuCategory, MenuTimeSlot } from '@/types/database';
import { saveTimeSlotAction, deleteTimeSlotAction, setTimeSlotActiveAction } from '@/app/actions/time-slots';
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
import { Clock3, Edit3, Loader2, Plus, Trash2 } from 'lucide-react';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

type Draft = {
  name: string;
  kind: 'menu' | 'happy_hour';
  start_time: string;
  end_time: string;
  days: number[];
  category_ids: string[];
  discount_percent: string;
  is_active: boolean;
};

const EMPTY: Draft = {
  name: '',
  kind: 'menu',
  start_time: '07:00',
  end_time: '11:00',
  days: [0, 1, 2, 3, 4, 5, 6],
  category_ids: [],
  discount_percent: '',
  is_active: true,
};

const fmt12 = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
};

export default function MenuTimingsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [slots, setSlots] = useState<MenuTimeSlot[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    const [slotRes, catRes] = await Promise.all([
      supabase.from('menu_time_slots').select('*').order('start_time'),
      supabase.from('menu_categories').select('*').order('sort_order'),
    ]);
    if (slotRes.error) toast.error('Could not load timings', { description: slotRes.error.message });
    setSlots((slotRes.data as MenuTimeSlot[]) || []);
    setCategories((catRes.data as MenuCategory[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const catName = (id: string) => categories.find((c) => c.id === id)?.name || 'Deleted category';
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const toggleIn = (list: (string | number)[], v: string | number) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  const openNew = (kind: Draft['kind']) => {
    setEditingId(null);
    setDraft(
      kind === 'menu'
        ? EMPTY
        : { ...EMPTY, kind, name: 'Happy Hours', start_time: '16:00', end_time: '18:00', discount_percent: '20' }
    );
    setOpen(true);
  };

  const openEdit = (s: MenuTimeSlot) => {
    setEditingId(s.id);
    setDraft({
      name: s.name,
      kind: s.kind,
      start_time: s.start_time.slice(0, 5),
      end_time: s.end_time.slice(0, 5),
      days: s.days,
      category_ids: s.category_ids,
      discount_percent: s.discount_percent ? String(Number(s.discount_percent)) : '',
      is_active: s.is_active,
    });
    setOpen(true);
  };

  const save = async () => {
    setSaving(true);
    const res = await saveTimeSlotAction(editingId, {
      ...draft,
      discount_percent: Number(draft.discount_percent || 0),
    });
    setSaving(false);
    if (res?.error) {
      toast.error('Could not save', { description: res.error });
      return;
    }
    toast.success('Saved');
    setOpen(false);
    load();
  };

  const remove = async (s: MenuTimeSlot) => {
    const res = await deleteTimeSlotAction(s.id);
    if (res?.error) {
      toast.error('Could not delete', { description: res.error });
      return;
    }
    toast.success(`${s.name} deleted`);
    load();
  };

  const toggle = async (s: MenuTimeSlot) => {
    const res = await setTimeSlotActiveAction(s.id, !s.is_active);
    if (res?.error) toast.error('Could not update', { description: res.error });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border pb-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-foreground flex items-center gap-2">
            <Clock3 className="h-7 w-7 text-primary" /> Menu Timings
          </h1>
          <p className="text-xs md:text-sm text-muted-foreground">
            Serve some categories only at certain times (Breakfast, Lunch), and run Happy Hour prices.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => openNew('menu')} className="h-11 gap-2 font-semibold">
            <Plus className="h-4 w-4" /> Menu time
          </Button>
          <Button onClick={() => openNew('happy_hour')} className="h-11 gap-2 font-semibold">
            <Plus className="h-4 w-4" /> Happy hour
          </Button>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : slots.length === 0 ? (
        <Card className="flex flex-col items-center justify-center border-dashed py-16 text-center">
          <Clock3 className="h-12 w-12 text-muted-foreground/60" />
          <h3 className="mt-4 text-base font-semibold">No timings yet</h3>
          <p className="mt-1 max-w-md text-xs text-muted-foreground">
            Without timings the full menu is always available at normal prices.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {slots.map((s) => (
            <Card key={s.id} className={`p-4 space-y-3 ${s.is_active ? '' : 'opacity-60'}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-lg font-black">{s.name}</p>
                  <p className="text-sm font-semibold text-primary">
                    {fmt12(s.start_time)} to {fmt12(s.end_time)}
                  </p>
                </div>
                <Badge
                  className={`border-0 text-[10px] font-bold ${
                    s.kind === 'happy_hour' ? 'bg-amber-500/20 text-amber-300' : 'bg-sky-500/20 text-sky-300'
                  }`}
                >
                  {s.kind === 'happy_hour' ? `HAPPY HOUR ${Number(s.discount_percent)}% OFF` : 'MENU TIME'}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {s.days.length === 7 ? 'Every day' : s.days.map((d) => DAY_LABELS[d]).join(', ')}
              </p>
              <p className="text-xs">
                {s.category_ids.length === 0
                  ? 'Whole menu'
                  : s.category_ids.map(catName).join(', ')}
                {s.kind === 'menu' && (
                  <span className="text-muted-foreground"> (hidden outside this time)</span>
                )}
              </p>
              <div className="flex items-center justify-between border-t border-border pt-3">
                <label className="flex items-center gap-2 text-xs">
                  <Switch checked={s.is_active} onCheckedChange={() => toggle(s)} />
                  {s.is_active ? 'On' : 'Off'}
                </label>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs" onClick={() => openEdit(s)}>
                    <Edit3 className="h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 gap-1 text-xs text-destructive"
                    onClick={() => remove(s)}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingId ? 'Edit' : 'New'} {draft.kind === 'happy_hour' ? 'Happy Hour' : 'Menu Time'}
            </DialogTitle>
            <DialogDescription>
              {draft.kind === 'happy_hour'
                ? 'Items in the picked categories (or the whole menu if none) get this discount during the time.'
                : 'The picked categories can only be ordered during this time. Other categories are not affected.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <Label className="text-xs">Name</Label>
              <Input
                value={draft.name}
                onChange={(e) => set({ name: e.target.value })}
                placeholder={draft.kind === 'happy_hour' ? 'Happy Hours' : 'Breakfast'}
                maxLength={40}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">From</Label>
                <Input type="time" value={draft.start_time} onChange={(e) => set({ start_time: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">To</Label>
                <Input type="time" value={draft.end_time} onChange={(e) => set({ end_time: e.target.value })} />
              </div>
            </div>
            {draft.kind === 'happy_hour' && (
              <div className="space-y-1">
                <Label className="text-xs">Discount %</Label>
                <Input
                  type="number"
                  min="1"
                  max="90"
                  value={draft.discount_percent}
                  onChange={(e) => set({ discount_percent: e.target.value })}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label className="text-xs">Days</Label>
              <div className="flex flex-wrap gap-1.5">
                {DAY_LABELS.map((d, i) => (
                  <Button
                    key={d}
                    type="button"
                    size="sm"
                    variant={draft.days.includes(i) ? 'default' : 'outline'}
                    onClick={() => set({ days: toggleIn(draft.days, i) as number[] })}
                    className="h-9 w-12 text-xs"
                  >
                    {d}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">
                Categories {draft.kind === 'happy_hour' && '(leave empty for the whole menu)'}
              </Label>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((c) => (
                  <Button
                    key={c.id}
                    type="button"
                    size="sm"
                    variant={draft.category_ids.includes(c.id) ? 'default' : 'outline'}
                    onClick={() => set({ category_ids: toggleIn(draft.category_ids, c.id) as string[] })}
                    className="h-9 text-xs"
                  >
                    {c.name}
                  </Button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={draft.is_active} onCheckedChange={(v) => set({ is_active: v })} /> On
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving || !draft.name.trim()}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

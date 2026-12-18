'use client';

import { use, useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { MenuCategory, MenuItem, ModifierGroup, ModifierOption } from '@/types/database';
import { formatMoney } from '@/lib/format';
import { ModifierDrawer } from '@/components/orders/ModifierDrawer';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { CheckCircle2, Clock, Loader2, Minus, Plus, ShoppingBag, XCircle } from 'lucide-react';

interface QrMenu {
  cafe_name: string;
  table_label: string;
  categories: MenuCategory[];
  items: MenuItem[];
}

interface CartLine {
  key: string;
  item: MenuItem;
  options: ModifierOption[];
  note: string;
  quantity: number;
}

type RequestStatus = { status: 'pending' | 'accepted' | 'rejected'; reject_reason: string | null };

const sortedGroups = (item: MenuItem): ModifierGroup[] =>
  [...(item.modifier_groups || [])]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((m) => m.group)
    .filter((g): g is ModifierGroup => Boolean(g));

const linePrice = (l: CartLine) =>
  Number(l.item.price) + l.options.reduce((s, o) => s + Number(o.price_delta), 0);

// Customer page opened by scanning the table QR. No login needed.
export default function QrOrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const supabase = useMemo(() => createClient(), []);
  const storageKey = `mehfil_qr_request_${token}`;

  const [menu, setMenu] = useState<QrMenu | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [category, setCategory] = useState<string>('all');
  const [cart, setCart] = useState<Record<string, CartLine>>({});
  const [modItem, setModItem] = useState<MenuItem | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [status, setStatus] = useState<RequestStatus | null>(null);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.rpc('get_qr_menu', { p_token: token });
      if (error) setLoadError(error.message);
      else setMenu(data as QrMenu);
    })();
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) setRequestId(saved);
    } catch {
      // Ignore storage errors
    }
  }, [supabase, token, storageKey]);

  const checkStatus = useCallback(async () => {
    if (!requestId) return;
    const { data, error } = await supabase.rpc('get_qr_request_status', {
      p_token: token,
      p_request_id: requestId,
    });
    if (!error) setStatus(data as RequestStatus);
  }, [requestId, supabase, token]);

  useEffect(() => {
    if (!requestId) return;
    checkStatus();
    const timer = setInterval(checkStatus, 5000);
    return () => clearInterval(timer);
  }, [requestId, checkStatus]);

  const add = (item: MenuItem, options: ModifierOption[] = [], itemNote = '') => {
    const key = `${item.id}__${options.map((o) => o.id).sort().join(',')}__${itemNote.trim()}`;
    setCart((prev) => ({
      ...prev,
      [key]: { key, item, options, note: itemNote.trim(), quantity: (prev[key]?.quantity || 0) + 1 },
    }));
  };

  const changeQty = (key: string, delta: number) =>
    setCart((prev) => {
      const line = prev[key];
      if (!line) return prev;
      const quantity = line.quantity + delta;
      if (quantity <= 0) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: { ...line, quantity: Math.min(20, quantity) } };
    });

  const lines = Object.values(cart);
  const count = lines.reduce((s, l) => s + l.quantity, 0);
  const total = lines.reduce((s, l) => s + linePrice(l) * l.quantity, 0);

  const send = async () => {
    setSending(true);
    setSendError(null);
    const { data, error } = await supabase.rpc('submit_qr_order', {
      p_token: token,
      p_items: lines.map((l) => ({
        menu_item_id: l.item.id,
        quantity: l.quantity,
        note: l.note || null,
        modifier_option_ids: l.options.map((o) => o.id),
      })),
      p_note: note.trim() || null,
      p_customer_name: name.trim() || null,
    });
    setSending(false);
    if (error) {
      setSendError(error.message);
      return;
    }
    const id = String(data);
    try {
      window.localStorage.setItem(storageKey, id);
    } catch {
      // Ignore storage errors
    }
    setCart({});
    setNote('');
    setCartOpen(false);
    setStatus({ status: 'pending', reject_reason: null });
    setRequestId(id);
  };

  const startNewOrder = () => {
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors
    }
    setRequestId(null);
    setStatus(null);
  };

  if (loadError) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center p-6 text-center">
        <XCircle className="h-12 w-12 text-destructive" />
        <p className="mt-3 text-base font-semibold">{loadError}</p>
      </main>
    );
  }

  if (!menu) {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </main>
    );
  }

  if (requestId && status) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-sm font-semibold text-muted-foreground">
          {menu.cafe_name} · Table {menu.table_label}
        </p>
        {status.status === 'pending' && (
          <>
            <Clock className="h-14 w-14 animate-pulse text-amber-400" />
            <h1 className="text-xl font-black">Order sent!</h1>
            <p className="text-sm text-muted-foreground">Our staff will confirm it in a moment.</p>
          </>
        )}
        {status.status === 'accepted' && (
          <>
            <CheckCircle2 className="h-14 w-14 text-emerald-400" />
            <h1 className="text-xl font-black">Order confirmed</h1>
            <p className="text-sm text-muted-foreground">It is being prepared. Pay at the counter when you are done.</p>
          </>
        )}
        {status.status === 'rejected' && (
          <>
            <XCircle className="h-14 w-14 text-destructive" />
            <h1 className="text-xl font-black">Order not accepted</h1>
            <p className="text-sm text-muted-foreground">{status.reject_reason}</p>
          </>
        )}
        {status.status !== 'pending' && (
          <Button onClick={startNewOrder} className="mt-2 h-11">
            Order something else
          </Button>
        )}
      </main>
    );
  }

  const shown = category === 'all' ? menu.items : menu.items.filter((i) => i.category_id === category);

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4 pb-28">
      <header className="border-b border-border pb-3">
        <h1 className="text-2xl font-black text-primary">{menu.cafe_name}</h1>
        <p className="text-sm text-muted-foreground">Table {menu.table_label} · Order from your phone</p>
      </header>

      <div className="flex gap-2 overflow-x-auto pb-1">
        <Button
          size="sm"
          variant={category === 'all' ? 'default' : 'outline'}
          onClick={() => setCategory('all')}
          className="h-9 shrink-0 rounded-full text-xs"
        >
          All
        </Button>
        {menu.categories.map((c) => (
          <Button
            key={c.id}
            size="sm"
            variant={category === c.id ? 'default' : 'outline'}
            onClick={() => setCategory(c.id)}
            className="h-9 shrink-0 rounded-full text-xs whitespace-nowrap"
          >
            {c.name}
          </Button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {shown.map((item) => {
          const inCart = lines.filter((l) => l.item.id === item.id).reduce((s, l) => s + l.quantity, 0);
          return (
            <Card
              key={item.id}
              onClick={() => (sortedGroups(item).length > 0 ? setModItem(item) : add(item))}
              className={`flex cursor-pointer items-center justify-between p-4 transition active:scale-[0.98] ${
                inCart ? 'border-primary/80 bg-primary/5' : ''
              }`}
            >
              <div>
                <p className="text-sm font-bold">{item.name}</p>
                <p className="text-xs font-semibold text-primary">{formatMoney(Number(item.price))}</p>
              </div>
              <div className="flex items-center gap-2">
                {inCart > 0 && <span className="text-sm font-black text-primary">{inCart}</span>}
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Plus className="h-4 w-4" />
                </span>
              </div>
            </Card>
          );
        })}
      </div>

      {count > 0 && (
        <div className="fixed inset-x-4 bottom-4 z-40 mx-auto max-w-2xl">
          <Button onClick={() => setCartOpen(true)} className="h-12 w-full justify-between rounded-2xl px-5 font-bold shadow-2xl">
            <span className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4" /> View order ({count})
            </span>
            <span>{formatMoney(total)}</span>
          </Button>
        </div>
      )}

      <Drawer open={cartOpen} onOpenChange={setCartOpen}>
        <DrawerContent className="p-4">
          <DrawerHeader>
            <DrawerTitle>Your order · Table {menu.table_label}</DrawerTitle>
            <DrawerDescription>Staff will confirm it before it goes to the kitchen.</DrawerDescription>
          </DrawerHeader>
          <div className="max-h-[60vh] space-y-3 overflow-y-auto p-2">
            {lines.map((l) => (
              <div key={l.key} className="flex items-center justify-between gap-2 border-b border-border pb-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{l.item.name}</p>
                  {l.options.length > 0 && (
                    <p className="text-xs text-muted-foreground">{l.options.map((o) => o.name).join(', ')}</p>
                  )}
                  {l.note && <p className="text-xs text-amber-300">{l.note}</p>}
                  <p className="text-xs font-semibold text-primary">{formatMoney(linePrice(l) * l.quantity)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => changeQty(l.key, -1)}>
                    <Minus className="h-3.5 w-3.5" />
                  </Button>
                  <span className="w-5 text-center text-sm font-bold">{l.quantity}</span>
                  <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => changeQty(l.key, 1)}>
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name (optional)"
              maxLength={60}
              className="h-11 text-base"
            />
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Anything for the kitchen? e.g. less spicy, no ice"
              maxLength={200}
              rows={2}
              className="text-base"
            />
            {sendError && <p className="text-sm text-destructive">{sendError}</p>}
            <div className="flex items-center justify-between pt-1 text-sm">
              <span className="text-muted-foreground">Total (before tax)</span>
              <span className="text-lg font-black">{formatMoney(total)}</span>
            </div>
            <Button onClick={send} disabled={sending || lines.length === 0} className="h-12 w-full text-base font-bold">
              {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Place order'}
            </Button>
          </div>
        </DrawerContent>
      </Drawer>

      <ModifierDrawer
        open={Boolean(modItem)}
        onOpenChange={(open) => !open && setModItem(null)}
        menuItem={modItem}
        groups={modItem ? sortedGroups(modItem) : []}
        onConfirm={(options, itemNote) => {
          if (modItem) add(modItem, options, itemNote);
        }}
      />
    </main>
  );
}

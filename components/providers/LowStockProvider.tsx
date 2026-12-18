'use client';

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';

export interface LowStockItem {
  id: string;
  name: string;
  unit: string;
  current_stock: number;
  min_threshold: number;
}

const LowStockContext = createContext<LowStockItem[]>([]);

/** Items at or below their alert threshold. Empty for roles without stock access. */
export const useLowStockItems = () => useContext(LowStockContext);

const fmtQty = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(n);
const SUMMARY_KEY = 'mehfil-low-stock-summary-shown';

/**
 * Watches inventory in realtime for owner/manager and:
 *  - shows one summary toast per browser session if anything is already low
 *  - shows a toast whenever an item newly drops to or below its threshold
 *    (for example, after an order uses up stock through its recipe)
 */
export function LowStockProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [lowItems, setLowItems] = useState<LowStockItem[]>([]);
  const knownLowRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    const openStock = { label: 'Open Stock', onClick: () => router.push('/manager/stock?low=1') };

    const load = async () => {
      const { data, error } = await supabase
        .from('inventory_items')
        .select('id, name, unit, current_stock, min_threshold')
        .order('name');
      if (cancelled || error || !data) return;

      const low = (data as LowStockItem[])
        .map((i) => ({ ...i, current_stock: Number(i.current_stock), min_threshold: Number(i.min_threshold) }))
        .filter((i) => i.current_stock <= i.min_threshold);
      setLowItems(low);

      const prev = knownLowRef.current;
      knownLowRef.current = new Set(low.map((i) => i.id));

      if (prev === null) {
        // First load: one summary per session
        if (low.length > 0 && !sessionStorage.getItem(SUMMARY_KEY)) {
          sessionStorage.setItem(SUMMARY_KEY, '1');
          toast.warning(`${low.length} stock item${low.length > 1 ? 's are' : ' is'} running low`, {
            description: low.slice(0, 3).map((i) => i.name).join(', ') + (low.length > 3 ? '…' : ''),
            duration: 8000,
            action: openStock,
          });
        }
        return;
      }

      for (const item of low) {
        if (prev.has(item.id)) continue;
        toast.warning(`Low stock: ${item.name}`, {
          description:
            item.current_stock <= 0
              ? `Out of stock. Alert level is ${fmtQty(item.min_threshold)} ${item.unit}.`
              : `Only ${fmtQty(item.current_stock)} ${item.unit} left (alert at ${fmtQty(item.min_threshold)} ${item.unit}).`,
          duration: 10000,
          action: openStock,
        });
      }
    };

    load();

    const channel = supabase
      .channel('low-stock-alerts')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_items' }, () => {
        load();
      })
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [enabled, supabase, router]);

  return <LowStockContext.Provider value={enabled ? lowItems : []}>{children}</LowStockContext.Provider>;
}

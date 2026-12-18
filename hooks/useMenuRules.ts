'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { MenuItem } from '@/types/database';

export interface MenuRules {
  hidden_category_ids: string[];
  category_discounts: Record<string, number>;
  all_discount: number;
  active_slots: { name: string; kind: 'menu' | 'happy_hour'; end_time: string }[];
}

// Time-based menu rules (hidden categories, happy hour prices), refreshed every minute.
export function useMenuRules() {
  const [rules, setRules] = useState<MenuRules | null>(null);
  useEffect(() => {
    const supabase = createClient();
    let stopped = false;
    const load = async () => {
      const { data, error } = await supabase.rpc('get_menu_rules');
      if (!stopped && !error && data) setRules(data as MenuRules);
    };
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);
  return rules;
}

export function happyHourPercent(item: MenuItem, rules: MenuRules | null) {
  if (!rules) return 0;
  return Math.max(Number(rules.category_discounts[item.category_id] || 0), Number(rules.all_discount || 0));
}

// Hide items that are not served now, and show happy hour prices (same maths as the server).
export function applyMenuRules(items: MenuItem[], rules: MenuRules | null): MenuItem[] {
  if (!rules) return items;
  const hidden = new Set(rules.hidden_category_ids);
  return items
    .filter((i) => !hidden.has(i.category_id))
    .map((i) => {
      const pct = happyHourPercent(i, rules);
      if (pct <= 0) return i;
      const price = Math.max(0, Number(i.price) - Math.round(Number(i.price) * pct) / 100);
      return { ...i, price, regular_price: Number(i.price) };
    });
}

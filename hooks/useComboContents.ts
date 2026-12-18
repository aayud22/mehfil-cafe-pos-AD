'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { COMBO_SELECT, ComboRow, comboContentsMap } from '@/lib/combo';

// Map of combo menu item id to "1x Cappuccino + 1x Veg Sandwich", for the kitchen.
export function useComboContents() {
  const [map, setMap] = useState<Record<string, string>>({});
  useEffect(() => {
    const supabase = createClient();
    supabase
      .from('menu_item_combo_items')
      .select(COMBO_SELECT)
      .then(({ data }) => setMap(comboContentsMap((data as unknown as ComboRow[]) || [])));
  }, []);
  return map;
}

export type ComboRow = { combo_id: string; quantity: number; item: { name: string } | { name: string }[] | null };

export const COMBO_SELECT = 'combo_id, quantity, item:menu_items!menu_item_combo_items_item_id_fkey(name)';

// combo menu item id -> "1x Cappuccino + 1x Veg Sandwich"
export function comboContentsMap(rows: ComboRow[]): Record<string, string> {
  const map: Record<string, string[]> = {};
  rows.forEach((r) => {
    const item = Array.isArray(r.item) ? r.item[0] : r.item;
    (map[r.combo_id] ||= []).push(`${r.quantity}x ${item?.name || 'Item'}`);
  });
  return Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v.join(' + ')]));
}

'use server';

import { createClient } from '@/lib/supabase/server';
import { menuItemRecipeSchema, RecipeLineInput } from '@/schemas/recipe';
import { revalidatePath } from 'next/cache';

export async function setMenuItemRecipeAction(menuItemId: string, lines: RecipeLineInput[]) {
  const parsed = menuItemRecipeSchema.safeParse({ menu_item_id: menuItemId, lines });
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message || 'Invalid recipe' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'Authentication required' };

  const { error } = await supabase.rpc('set_menu_item_recipe', {
    p_menu_item_id: parsed.data.menu_item_id,
    p_lines: parsed.data.lines,
  });

  if (error) return { error: error.message };

  revalidatePath('/manager/menu');
  revalidatePath('/manager/stock');
  return { success: true };
}

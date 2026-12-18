import { z } from 'zod';

export const recipeLineSchema = z.object({
  inventory_item_id: z.string().uuid('Pick an ingredient'),
  quantity: z.coerce.number().positive('Quantity must be greater than 0').max(100000),
});

export const menuItemRecipeSchema = z
  .object({
    menu_item_id: z.string().uuid('Invalid menu item'),
    lines: z.array(recipeLineSchema).max(30, 'Too many ingredients'),
  })
  .refine(
    (v) => new Set(v.lines.map((l) => l.inventory_item_id)).size === v.lines.length,
    { message: 'Each ingredient can be added only once', path: ['lines'] }
  );

export type RecipeLineInput = z.infer<typeof recipeLineSchema>;
export type MenuItemRecipeInput = z.infer<typeof menuItemRecipeSchema>;

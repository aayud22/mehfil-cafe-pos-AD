import { z } from "zod";

export const couponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{3,20}$/, "Code must be 3 to 20 letters or numbers, no spaces"),
    description: z.string().trim().max(120, "Keep it under 120 characters").nullable().optional(),
    discount_type: z.enum(["percent", "flat"]),
    discount_value: z.coerce.number().positive("Discount must be more than 0"),
    min_bill: z.coerce.number().min(0, "Minimum bill cannot be negative").default(0),
    max_discount: z.coerce.number().positive("Max discount must be more than 0").nullable().optional(),
    valid_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    valid_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    usage_limit: z.coerce.number().int().positive("Usage limit must be at least 1").nullable().optional(),
    is_active: z.boolean().default(true),
  })
  .refine((d) => d.discount_type !== "percent" || d.discount_value <= 100, {
    message: "Percent discount cannot be more than 100",
    path: ["discount_value"],
  })
  .refine((d) => !d.valid_from || !d.valid_to || d.valid_from <= d.valid_to, {
    message: "End date must be after start date",
    path: ["valid_to"],
  });

export type CouponInput = z.input<typeof couponSchema>;

export const comboItemsSchema = z.object({
  combo_id: z.string().uuid(),
  items: z
    .array(
      z.object({
        item_id: z.string().uuid("Pick a menu item"),
        quantity: z.coerce.number().int().min(1).max(20),
      })
    )
    .max(10, "A combo can have at most 10 items"),
});

export type ComboLineInput = z.infer<typeof comboItemsSchema>["items"][number];

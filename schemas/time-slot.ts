import { z } from "zod";

const hhmm = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Pick a time");

export const timeSlotSchema = z
  .object({
    name: z.string().trim().min(1, "Give it a name").max(40, "Keep the name under 40 characters"),
    kind: z.enum(["menu", "happy_hour"]),
    start_time: hhmm,
    end_time: hhmm,
    days: z.array(z.number().int().min(0).max(6)).min(1, "Pick at least one day"),
    category_ids: z.array(z.string().uuid()),
    discount_percent: z.coerce.number().min(0).max(90, "Happy hour discount can be at most 90%").default(0),
    is_active: z.boolean().default(true),
  })
  .refine((d) => d.start_time.slice(0, 5) !== d.end_time.slice(0, 5), {
    message: "Start and end time cannot be the same",
    path: ["end_time"],
  })
  .refine((d) => d.kind !== "menu" || d.category_ids.length > 0, {
    message: "Pick the categories that are only served in this time",
    path: ["category_ids"],
  })
  .refine((d) => d.kind !== "happy_hour" || d.discount_percent > 0, {
    message: "Set a discount for the happy hour",
    path: ["discount_percent"],
  });

export type TimeSlotInput = z.input<typeof timeSlotSchema>;

import { z } from "zod";
import { sanitizeAttribution } from "./attribution.ts";

/**
 * Request validation for POST /api/orders.
 *
 * The browser is untrusted: every field is trimmed, control characters are
 * stripped, and lengths are bounded before the payload reaches the order
 * writer. Prices are deliberately NOT part of this schema — the server always
 * recomputes them from the database.
 */

export const MAX_ITEMS = 50;
export const MAX_QTY = 99;

/** Removes control characters and collapses whitespace, then trims. */
export function cleanText(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanString(min: number, max: number, label: string) {
  return z
    .string()
    .transform(cleanText)
    .pipe(
      z
        .string()
        .min(min, `${label} مطلوب`)
        .max(max, `${label} طويل زيادة، اختصره شوية`),
    );
}

export const orderRequestSchema = z.object({
  customerName: cleanString(2, 200, "الاسم"),
  phone: z
    .string()
    .transform(cleanText)
    .pipe(
      z
        .string()
        .regex(/^[+0-9][0-9()\s-]{5,20}$/, "اكتب رقم موبايل مصري صحيح"),
    ),
  country: cleanString(1, 80, "الدولة"),
  /**
   * Safka price-list `cities[].id` (a short numeric string) chosen at checkout.
   * OPTIONAL: an unknown id, a city from another governorate, or no id at all
   * simply omits `city` from the Safka payload. Existence and governorate match
   * are checked server-side (create) against `safka_cities`, never here — the
   * browser's claim is not evidence.
   *
   * The old free-text `city` field was dropped deliberately: Safka casts `city`
   * to a Number, so text became NaN and the whole order 400'd.
   */
  cityId: z.string().max(16, "المدينة طويلة زيادة").optional().default(""),
  // Safka price-list (pricing) document _id chosen at checkout. Validity is
  // checked against governorate_pricing server-side (create), not here.
  shippingGovernorate: cleanString(2, 120, "المحافظة"),
  address: cleanString(3, 300, "العنوان"),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        qty: z.coerce.number().int().min(1).max(MAX_QTY),
        // Safka property _id chosen by the customer when the product has
        // more than one available variant. Validated server-side against
        // the product's authoritative variants, never trusted as-is.
        variantId: z.string().trim().max(120).optional().nullable(),
      }),
    )
    .min(1, "اختر منتج الأول علشان تكمل الطلب")
    .max(MAX_ITEMS, "عدد المنتجات كبير زيادة"),
  // Landing-page bundle offer marker. Carries NO price: the server
  // validates it is exactly the chair product and prices the offer itself.
  offer: z.literal("chair").optional(),
  // One key per checkout attempt: a double tap / retry of the SAME attempt
  // returns the already-created order instead of creating a second one.
  // A new intentional order uses a fresh key.
  idempotencyKey: z.string().uuid().optional(),
  // Internal source attribution (UTM/fbclid from the ad link). Optional and
  // sanitised; a malformed value is dropped, never a checkout error.
  attribution: z
    .unknown()
    .optional()
    .transform((value) => sanitizeAttribution(value) ?? undefined),
  // Honeypot: real users never see or fill this hidden field.
  website: z.string().max(200).optional().default(""),
});

export type OrderRequest = z.infer<typeof orderRequestSchema>;

export function isHoneypotFilled(value: string | undefined): boolean {
  return Boolean(value && value.trim().length > 0);
}

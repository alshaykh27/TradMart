/**
 * Pure parsing of Safka properties stored in products.variants.
 *
 * Safka shape (webhook + API): [{ _id, key, value, min, sale_price,
 * is_available }] where `key` is the customer-facing variant label
 * (colour/size/…) and `value` is that variant's available stock.
 * Shared by the product page, cart and order writer so every layer agrees
 * on what a selectable variant is.
 */

export type ProductVariant = {
  id: string;
  label: string;
  /** Available stock for this variant, or null when Safka did not say. */
  stock: number | null;
  available: boolean;
};

function text(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function stockOf(value: unknown): number | null {
  const num = typeof value === "string" ? Number(value) : value;
  if (typeof num !== "number" || !Number.isFinite(num)) return null;
  return Math.max(0, Math.trunc(num));
}

export function parseProductVariants(raw: unknown): ProductVariant[] {
  if (!Array.isArray(raw)) return [];
  const out: ProductVariant[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const id = text(record._id ?? record.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const stock = stockOf(record.value);
    out.push({
      id,
      label: text(record.key ?? record.name ?? record.label) ?? "اختيار",
      stock,
      available: record.is_available !== false && (stock === null || stock > 0),
    });
  }
  return out;
}

export function availableVariants(raw: unknown): ProductVariant[] {
  return parseProductVariants(raw).filter((variant) => variant.available);
}

/** Customer must choose only when more than one variant can actually ship. */
export function requiresVariantChoice(raw: unknown): boolean {
  return availableVariants(raw).length > 1;
}

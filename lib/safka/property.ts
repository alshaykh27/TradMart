import "server-only";
import { createSafkaClient } from "./client";
import { resolveSafkaPropertyId, type SafkaOrderLineInput } from "./order-payload";
import { parseProductVariants } from "@/lib/products/variants";

type ProductLike = {
  id: string;
  safka_product_id: string | null;
  variants: unknown;
  commission: number | string | null;
};

type PersistVariants = (productId: string, variants: unknown) => Promise<void>;

/**
 * Returns the product with authoritative variants. Stored variants with ids
 * are used first; when a product has none (most older syncs), the Safka
 * product detail is fetched and persisted. `forceRefresh` re-fetches when a
 * customer-selected variant is not in the stored list (stale sync).
 * No id is ever invented: a failed lookup leaves variants as stored.
 */
export async function ensureProductVariants<T extends ProductLike>(
  product: T,
  persistVariants: PersistVariants,
  forceRefresh = false,
): Promise<T> {
  if (!product.safka_product_id) return product;
  if (!forceRefresh && parseProductVariants(product.variants).length > 0) {
    return product;
  }
  try {
    const client = createSafkaClient();
    const detail = await client.getProduct(product.safka_product_id);
    const properties = detail.product?.properties ?? [];
    if (properties.length === 0) return product;
    const variants = properties.map((entry) => ({
      _id: entry._id ?? null,
      key: entry.key ?? null,
      value: entry.value ?? null,
      min: entry.min ?? null,
      sale_price: entry.sale_price ?? null,
      is_available: entry.is_available !== false,
    }));
    await persistVariants(product.id, variants).catch(() => undefined);
    return { ...product, variants };
  } catch (error) {
    console.error(
      "[safka] variant lookup failed for",
      product.safka_product_id,
      error instanceof Error ? error.message : String(error),
    );
    return product;
  }
}

/**
 * Resolves each line's Safka property id. A customer-selected property
 * (already validated against the product's variants) wins; otherwise the
 * single/first available stored property is used, fetching authoritative
 * variants from Safka when none are stored.
 */
export async function resolveSafkaLines(
  lines: {
    product: ProductLike | undefined;
    quantity: number;
    safkaPropertyId?: string | null;
  }[],
  persistVariants: PersistVariants,
): Promise<SafkaOrderLineInput[]> {
  const resolved: SafkaOrderLineInput[] = [];

  for (const { product, quantity, safkaPropertyId } of lines) {
    let propertyId = safkaPropertyId ?? null;
    if (!propertyId && product) {
      const ensured = await ensureProductVariants(product, persistVariants);
      const available = parseProductVariants(ensured.variants).filter(
        (variant) => variant.available,
      );
      propertyId = available[0]?.id ?? resolveSafkaPropertyId(ensured.variants);
    }

    resolved.push({
      safkaProductId: product?.safka_product_id ?? null,
      safkaPropertyId: propertyId,
      quantity,
      commission: product?.commission == null ? null : Number(product.commission),
    });
  }

  return resolved;
}

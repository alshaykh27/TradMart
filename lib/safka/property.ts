import "server-only";
import { createSafkaClient } from "./client";
import { resolveSafkaPropertyId, type SafkaOrderLineInput } from "./order-payload";

type ProductLike = {
  id: string;
  safka_product_id: string | null;
  variants: unknown;
  commission: number | string | null;
};

/**
 * Resolves each line's Safka property id. Stored variants are used first;
 * when a product has none (older syncs discarded a single property), the
 * authoritative Safka product detail is fetched and its first available
 * property is used and persisted back to products.variants. No id is ever
 * invented: a failed lookup leaves the line unresolved and the payload
 * builder surfaces its warning internally.
 */
export async function resolveSafkaLines(
  lines: { product: ProductLike | undefined; quantity: number }[],
  persistVariants: (productId: string, variants: unknown) => Promise<void>,
): Promise<SafkaOrderLineInput[]> {
  const client = createSafkaClient();
  const resolved: SafkaOrderLineInput[] = [];

  for (const { product, quantity } of lines) {
    let propertyId = resolveSafkaPropertyId(product?.variants);

    if (!propertyId && product?.safka_product_id) {
      try {
        const detail = await client.getProduct(product.safka_product_id);
        const properties = detail.product?.properties ?? [];
        const available = properties.filter((entry) => entry.is_available !== false);
        propertyId = resolveSafkaPropertyId(available.length > 0 ? available : properties);
        if (propertyId && properties.length > 0) {
          await persistVariants(
            product.id,
            properties.map((entry) => ({
              _id: entry._id ?? null,
              key: entry.key ?? null,
              value: entry.value ?? null,
              min: entry.min ?? null,
              sale_price: entry.sale_price ?? null,
              is_available: entry.is_available !== false,
            })),
          ).catch(() => undefined);
        }
      } catch (error) {
        console.error(
          "[safka] property lookup failed for",
          product.safka_product_id,
          error instanceof Error ? error.message : String(error),
        );
      }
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

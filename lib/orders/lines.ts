import { lineTotal, roundMoney } from "./pricing.ts";
import {
  availableVariants,
  parseProductVariants,
  type ProductVariant,
} from "../products/variants.ts";

/**
 * Pure, dependency-free decision logic for turning a validated cart into
 * order lines. Kept apart from lib/orders/create.ts (which does the DB I/O and
 * imports "server-only") so it is unit-testable with the Node test runner.
 *
 * Prices always come from the database product row passed in here — the
 * browser never supplies a price. Variant choice and stock are enforced here
 * too: the browser's claim is never evidence.
 */

export class OrderValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrderValidationError";
  }
}

export type OrderableProduct = {
  id: string;
  name?: string;
  price: number;
  stock: number | null;
  is_published: boolean;
  status: string;
  variants?: unknown;
};

export type RequestedLine = {
  productId: string;
  qty: number;
  variantId?: string | null;
};

export type OrderLine = {
  product_id: string;
  quantity: number;
  price: number;
  safka_property_id: string | null;
  variant_label: string | null;
};

export type BuiltOrderLines = {
  rows: OrderLine[];
  subtotal: number;
};

function stockError(name: string | undefined, available: number): OrderValidationError {
  const label = name?.trim() ? `«${name.trim()}»` : "منتج في طلبك";
  return new OrderValidationError(
    available > 0
      ? `المتاح من ${label} ${available} بس، قلل الكمية وحاول تاني`
      : `${label} خلص من المخزون، راجع طلبك وحاول تاني`,
  );
}

export function buildOrderLines(
  requested: RequestedLine[] | Map<string, number>,
  products: OrderableProduct[],
): BuiltOrderLines {
  const lines: RequestedLine[] =
    requested instanceof Map
      ? [...requested].map(([productId, qty]) => ({ productId, qty }))
      : requested;
  const byId = new Map(products.map((product) => [product.id, product]));

  // Aggregate per product+variant, and per product/variant for stock checks
  // (two lines of the same variant must not each pass against full stock).
  const aggregated = new Map<string, RequestedLine>();
  for (const line of lines) {
    const key = `${line.productId}:${line.variantId ?? ""}`;
    const existing = aggregated.get(key);
    if (existing) existing.qty += line.qty;
    else aggregated.set(key, { ...line });
  }

  let subtotal = 0;
  const rows: OrderLine[] = [];
  const productQty = new Map<string, number>();
  const variantQty = new Map<string, number>();

  for (const line of aggregated.values()) {
    const product = byId.get(line.productId);
    if (!product || !product.is_published || product.status !== "active") {
      throw new OrderValidationError("منتج في طلبك مش متاح دلوقتي، راجع طلبك وحاول تاني");
    }

    const variants = parseProductVariants(product.variants);
    const available = variants.filter((variant) => variant.available);
    let chosen: ProductVariant | null = null;

    if (available.length > 1) {
      if (!line.variantId) {
        throw new OrderValidationError(
          `اختر اللون أو المقاس لمنتج «${product.name?.trim() || "المنتج"}» الأول علشان تكمل الطلب`,
        );
      }
      chosen = available.find((variant) => variant.id === line.variantId) ?? null;
      if (!chosen) {
        throw new OrderValidationError(
          `الاختيار ده لمنتج «${product.name?.trim() || "المنتج"}» مش متاح دلوقتي، اختر اختيار تاني`,
        );
      }
    } else if (available.length === 1) {
      // Single property stays automatic; a stale/different client choice is
      // ignored in favour of the only shippable variant.
      chosen = available[0];
    } else if (variants.length > 0) {
      throw stockError(product.name, 0);
    }

    const totalForProduct = (productQty.get(line.productId) ?? 0) + line.qty;
    productQty.set(line.productId, totalForProduct);
    const productStock = product.stock ?? 0;
    if (productStock <= 0 || totalForProduct > productStock) {
      throw stockError(product.name, Math.max(0, productStock));
    }

    if (chosen && chosen.stock !== null) {
      const key = `${line.productId}:${chosen.id}`;
      const totalForVariant = (variantQty.get(key) ?? 0) + line.qty;
      variantQty.set(key, totalForVariant);
      if (totalForVariant > chosen.stock) {
        throw stockError(
          product.name ? `${product.name} (${chosen.label})` : chosen.label,
          chosen.stock,
        );
      }
    }

    const price = Number(product.price);
    subtotal += lineTotal(price, line.qty);
    rows.push({
      product_id: line.productId,
      quantity: line.qty,
      price,
      safka_property_id: chosen?.id ?? null,
      variant_label: available.length > 1 ? (chosen?.label ?? null) : null,
    });
  }

  return { rows, subtotal: roundMoney(subtotal) };
}

export { availableVariants };

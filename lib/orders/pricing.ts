/**
 * Pure money math for checkout. No imports and no environment access on
 * purpose: this module is unit-testable with the Node test runner and is the
 * single source of truth for how a cart becomes an order total.
 *
 * Shipping is the per-governorate Safka fee (+ optional markup), resolved by
 * the server from `governorate_pricing` and `settings` — never hardcoded here.
 */

export type OrderTotals = {
  subtotal: number;
  shippingFee: number;
  total: number;
};

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function lineTotal(unitPrice: number, qty: number): number {
  return roundMoney(unitPrice * qty);
}

export function computeOrderTotals(
  subtotal: number,
  shippingFee: number,
): OrderTotals {
  const safeSubtotal = roundMoney(Math.max(0, subtotal));
  const safeShipping = roundMoney(Math.max(0, Number(shippingFee) || 0));
  return {
    subtotal: safeSubtotal,
    shippingFee: safeShipping,
    total: roundMoney(safeSubtotal + safeShipping),
  };
}

export type FoldedOrderLine = {
  /** Base price (cost + commission), before the folded shipping. */
  price: number;
  /** Shipping amount folded into the displayed price for this line. */
  fold: number;
  qty: number;
};

/**
 * Totals for a cart where EVERY line has shipping folded into its displayed
 * price ("free shipping"). The customer was shown one fixed price per line,
 * so the charged total is exactly the sum of those displayed prices — a
 * governorate whose real Safka fee (85-110) exceeds the folded amount must
 * NOT raise the total above the advertised price. The stored subtotal is
 * total minus the real shipping fee (same shape as the chair bundle offer),
 * so the difference comes out of commission, never out of the customer.
 */
export function computeFoldedOrderTotals(
  lines: FoldedOrderLine[],
  shippingFee: number,
): OrderTotals {
  const safeShipping = roundMoney(Math.max(0, Number(shippingFee) || 0));
  const total = roundMoney(
    lines.reduce(
      (sum, line) =>
        sum + lineTotal(Math.max(0, line.price) + Math.max(0, line.fold), line.qty),
      0,
    ),
  );
  return {
    subtotal: roundMoney(total - safeShipping),
    shippingFee: safeShipping,
    total,
  };
}

/**
 * Exact Safka commission for a fixed-total (folded-shipping) order:
 * total collected - product cost - the one real governorate shipping fee.
 * Per-unit commission x qty would overstate it whenever the real fee
 * differs from the folded amount.
 */
export function foldedOrderCommission(
  total: number,
  costTotal: number,
  safkaShippingFee: number,
): number {
  return roundMoney(total - costTotal - safkaShippingFee);
}
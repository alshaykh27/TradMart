/**
 * Prayer-chair landing-page offer pricing (/lp/chair).
 *
 * Pure money math, shared by the order form (display only) and the server
 * order writer (the authority — the browser never sends a price).
 *
 * Offer, shipping included, one shipment (prices set 2026-12-23):
 *   1 chair  = 499 EGP
 *   2 chairs = 899 EGP (bundle discount, not 2 x 499)
 *   3 chairs = 1,299 EGP
 *   each extra chair beyond 2 = +400 EGP
 *
 * Safka commission for an offer order is NOT per-unit commission x qty:
 *   commission = total collected - (unit cost x qty) - Safka shipping (once)
 * e.g. Cairo (85 shipping): 1 chair 499-225-85 = 189,
 * 2 chairs 899-225x2-85 = 364, 3 chairs 1299-225x3-85 = 539.
 */

export const CHAIR_PRODUCT_ID = "1789060a-89e4-4d87-8c89-32ba0412579a";
export const CHAIR_OFFER_MAX_QTY = 10;
export const CHAIR_SINGLE_TOTAL = 499;
export const CHAIR_TWO_TOTAL = 899;
export const CHAIR_EXTRA_UNIT = 400;

/** Pre-2026-12-23 offer totals, kept so stored orders at the old price
 * (1 = 549, 2 = 999, each extra +450) are still recognised as offer
 * orders when forwarded to Safka from admin. */
const LEGACY_SINGLE_TOTAL = 549;
const LEGACY_TWO_TOTAL = 999;
const LEGACY_EXTRA_UNIT = 450;

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isValidChairOfferQty(qty: number): boolean {
  return Number.isInteger(qty) && qty >= 1 && qty <= CHAIR_OFFER_MAX_QTY;
}

/** Customer total (shipping included) for the chair offer. */
export function chairOfferTotal(qty: number): number {
  if (!isValidChairOfferQty(qty)) {
    throw new Error(`Invalid chair offer quantity: ${qty}`);
  }
  if (qty === 1) return CHAIR_SINGLE_TOTAL;
  return CHAIR_TWO_TOTAL + (qty - 2) * CHAIR_EXTRA_UNIT;
}

/** What the same chairs would cost bought one by one (for "you save"). */
export function chairOfferListTotal(qty: number): number {
  return CHAIR_SINGLE_TOTAL * qty;
}

export function chairOfferSavings(qty: number): number {
  return Math.max(0, chairOfferListTotal(qty) - chairOfferTotal(qty));
}

/**
 * Merchant commission Safka should record for an offer order:
 * total collected minus product cost for every chair minus the one
 * governorate shipping fee.
 */
export function chairOfferCommission(
  total: number,
  qty: number,
  unitCost: number,
  safkaShippingFee: number,
): number {
  return round2(total - unitCost * qty - safkaShippingFee);
}

/** True when a stored order total matches the offer for its quantity,
 * at either the current or the legacy (pre-2026-12-23) price. */
export function isChairOfferOrder(total: number, qty: number): boolean {
  if (!isValidChairOfferQty(qty)) return false;
  const legacyTotal =
    qty === 1 ? LEGACY_SINGLE_TOTAL : LEGACY_TWO_TOTAL + (qty - 2) * LEGACY_EXTRA_UNIT;
  return round2(total) === chairOfferTotal(qty) || round2(total) === legacyTotal;
}

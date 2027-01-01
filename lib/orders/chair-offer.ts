/**
 * Prayer-chair landing-page offer pricing (/lp/chair).
 *
 * Pure money math, shared by the order form (display only) and the server
 * order writer (the authority — the browser never sends a price).
 *
 * Offer, shipping included, one shipment (prices set 2026-12-25):
 *   1 chair  = 549 EGP
 *   2 chairs = 999 EGP (bundle discount, not 2 x 549)
 *   3 chairs = 1,299 EGP (unchanged)
 *   each extra chair beyond 2 = +300 EGP, so 3 chairs stay 1,299
 *
 * Safka commission for an offer order is NOT per-unit commission x qty:
 *   commission = total collected - (unit cost x qty) - Safka shipping (once)
 * e.g. Cairo (85 shipping): 1 chair 549-225-85 = 239,
 * 2 chairs 999-225x2-85 = 464, 3 chairs 1299-225x3-85 = 539.
 */

export const CHAIR_PRODUCT_ID = "1789060a-89e4-4d87-8c89-32ba0412579a";
export const CHAIR_OFFER_MAX_QTY = 10;
export const CHAIR_SINGLE_TOTAL = 549;
export const CHAIR_TWO_TOTAL = 999;
export const CHAIR_EXTRA_UNIT = 300;

/** Earlier offer totals, kept so stored orders at those prices are still
 * recognised as offer orders when forwarded to Safka from admin:
 * 2026-12-23 to 2026-12-25: 1 = 499, 2 = 899, each extra +400.
 * Before 2026-12-23: 1 = 549, 2 = 999, each extra +450. */
const LEGACY_OFFERS = [
  { single: 499, two: 899, extra: 400 },
  { single: 549, two: 999, extra: 450 },
] as const;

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
 * at either the current or an earlier price. */
export function isChairOfferOrder(total: number, qty: number): boolean {
  if (!isValidChairOfferQty(qty)) return false;
  if (round2(total) === chairOfferTotal(qty)) return true;
  return LEGACY_OFFERS.some((offer) => {
    const legacyTotal =
      qty === 1 ? offer.single : offer.two + (qty - 2) * offer.extra;
    return round2(total) === legacyTotal;
  });
}

/** Parse ?offer=1|2|3 from an ad link; anything else defaults to 1. */
export function parseChairOfferParam(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const qty = Number(raw);
  return qty === 2 || qty === 3 ? qty : 1;
}

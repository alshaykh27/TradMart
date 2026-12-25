import "server-only";
import { randomUUID } from "node:crypto";
import type { TablesInsert } from "@/types/database";
import { createAdminClient } from "@/lib/supabase/admin";
import { getShippingSettings } from "@/lib/settings";
import {
  computeFoldedOrderTotals,
  computeOrderTotals,
  foldedOrderCommission,
  roundMoney,
} from "./pricing";
import { allLinesFolded, shippingFoldApplied } from "@/lib/products/pricing";
import { buildOrderLines, OrderValidationError } from "./lines";
import {
  CHAIR_PRODUCT_ID,
  chairOfferCommission,
  chairOfferTotal,
  isValidChairOfferQty,
} from "./chair-offer";
import { ensureProductVariants, resolveSafkaLines } from "@/lib/safka/property";
import { parseProductVariants } from "@/lib/products/variants";
import { resolveOrderCity } from "@/lib/safka/cities";
import { sendSafkaOrder } from "@/lib/safka/orders";
import { sendNewOrderTelegramAlert } from "@/lib/notify/telegram";
import type { SafkaOrderLineInput } from "@/lib/safka/order-payload";
import { attributionLabel, type OrderAttribution } from "./attribution";

export { OrderValidationError } from "./lines";

/**
 * Server-side order creation for the cash-on-delivery checkout.
 *
 * The browser never sends a price: the server looks every product up in
 * Supabase, re-computes the subtotal from current DB prices, reads the
 * per-governorate shipping fee from `governorate_pricing` (+ the optional
 * markup from `settings`), and only then writes the order + order_items rows
 * through the service-role client (anon has no policies on orders/order_items).
 *
 * `shippingGovernorate` is the Safka price-list (pricing) document `_id` the
 * customer chose; it is ALSO stored on the order so it can be forwarded
 * verbatim to Safka when order sending is enabled.
 */

export type OrderItemInput = {
  productId: string;
  qty: number;
  /** Customer-chosen Safka property _id; required when >1 variant ships. */
  variantId?: string | null;
};

export type CreateOrderInput = {
  customerName: string;
  phone: string;
  country: string;
  /**
   * Client-selected Safka city id, or null/empty for none. Treated as a HINT:
   * it is looked up in `safka_cities` and discarded unless it belongs to the
   * governorate actually being shipped to. On any mismatch the order proceeds
   * with no city rather than failing — a wrong city must never block checkout,
   * and a guessed one must never reach Safka.
   */
  cityId: string | null;
  /** Safka price-list document _id (governorate_pricing.governorate_id). */
  shippingGovernorate: string;
  address: string;
  items: OrderItemInput[];
  /**
   * /lp/chair bundle offer: exactly the chair product, priced server-side
   * (1 = 549, 2 = 999, 3 = 1,299, each extra +300, shipping included once). The
   * browser sends no price; anything else with this flag is rejected.
   */
  chairOffer?: boolean;
  /** One key per checkout attempt; a replay returns the existing order. */
  idempotencyKey?: string;
  /** Internal ad-source attribution (UTM/fbclid); never shown to customer. */
  attribution?: OrderAttribution;
};

export type CreateOrderResult = {
  orderId: string;
  /**
   * Shared dedup key for the Purchase event. Minted here, server-side, so the
   * Conversions API / TikTok Events API send and the browser pixel send all use
   * the identical value and the platform counts the order once, not twice.
   */
  eventId: string;
  subtotal: number;
  shippingFee: number;
  total: number;
  currency: "EGP";
  items: { productId: string; qty: number; price: number }[];
  /** True when this response replays an order created by the same attempt. */
  duplicate?: boolean;
};

/** Validation failures map to 422 in the route handler. */
const MAX_ITEMS = 50;
const MAX_QTY = 99;
const MAX_FIELD_LENGTH = 300;

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function validateRequired(value: string, label: string, max = MAX_FIELD_LENGTH): string {
  const cleaned = clean(value);
  if (!cleaned) {
    throw new OrderValidationError(`${label} مطلوب`);
  }
  if (cleaned.length > max) {
    throw new OrderValidationError(`${label} طويل زيادة، اختصره شوية`);
  }
  return cleaned;
}

function validatePhone(phone: string): string {
  const cleaned = clean(phone);
  if (!/^[+0-9][0-9()\s-]{5,20}$/.test(cleaned)) {
    throw new OrderValidationError("اكتب رقم موبايل مصري صحيح");
  }
  return cleaned;
}

export async function createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
  const customerName = validateRequired(input.customerName, "الاسم");
  const phone = validatePhone(input.phone);
  const country = validateRequired(input.country, "الدولة", 80);
  const shippingGovernorate = validateRequired(
    input.shippingGovernorate,
    "المحافظة",
    120,
  );
  const address = validateRequired(input.address, "العنوان");

  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new OrderValidationError("اختر منتج الأول علشان تكمل الطلب");
  }
  if (input.items.length > MAX_ITEMS) {
    throw new OrderValidationError("عدد المنتجات كبير زيادة");
  }

  const requested = input.items
    .map((item) => ({
      productId: String(item.productId ?? "").trim(),
      qty: Math.trunc(Number(item.qty)),
      variantId: item.variantId?.trim() ? item.variantId.trim() : null,
    }))
    .filter((item) => item.productId.length > 0 && item.qty > 0);

  if (requested.length === 0) {
    throw new OrderValidationError("اختر منتج الأول علشان تكمل الطلب");
  }
  if (requested.some((item) => item.qty > MAX_QTY)) {
    throw new OrderValidationError("الكمية كبيرة زيادة، قللها وحاول تاني");
  }

  const chairLines = requested.filter((item) => item.productId === CHAIR_PRODUCT_ID);
  const chairOfferQty = input.chairOffer
    ? chairLines.reduce((sum, item) => sum + item.qty, 0)
    : undefined;
  if (input.chairOffer) {
    if (
      requested.length !== chairLines.length ||
      chairOfferQty === undefined ||
      !isValidChairOfferQty(chairOfferQty)
    ) {
      throw new OrderValidationError("العرض ده مش متاح دلوقتي، راجع طلبك وحاول تاني");
    }
  }

  const ids = [...new Set(requested.map((item) => item.productId))];

  const admin = createAdminClient();

  // Idempotent replay: the same checkout attempt (double tap, retry after a
  // lost response) returns the order it already created — no second order,
  // no second Safka send, no second Telegram alert.
  if (input.idempotencyKey) {
    const existing = await findOrderByIdempotencyKey(admin, input.idempotencyKey);
    if (existing) return existing;
  }

  // The chosen id must be in the synced Safka price list; if it is not, this
  // order has no valid shipping fee and must be rejected.
  const { data: governorateRow, error: governorateError } = await admin
    .from("governorate_pricing")
    .select("governorate_id, name_ar, safka_shipping_fee")
    .eq("governorate_id", shippingGovernorate)
    .maybeSingle();

  if (governorateError || !governorateRow) {
    throw new OrderValidationError("اختر محافظة من القائمة علشان نوصلّك");
  }
  const governorateName = governorateRow.name_ar;

  // Optional city: kept only if it really exists and belongs to this
  // governorate. Lookup failures degrade to "no city" — the Safka payload then
  // omits `city` entirely (see lib/safka/order-payload.ts) instead of sending
  // a value Safka would cast to NaN.
  const city = await resolveOrderCity(input.cityId, shippingGovernorate, async (cityId) => {
    try {
      const { data, error } = await admin
        .from("safka_cities")
        .select("governorate_id, name_ar")
        .eq("city_id", cityId)
        .maybeSingle();
      if (error) {
        console.warn("[orders] city lookup failed, omitting city:", error.message);
        return null;
      }
      return data;
    } catch (error) {
      console.warn(
        "[orders] city lookup threw, omitting city:",
        error instanceof Error ? error.message : String(error),
      );
      return null;
    }
  });

  const shippingSettings = await getShippingSettings();
  const safkaShippingFee = roundMoney(Number(governorateRow.safka_shipping_fee));
  const shippingFee = roundMoney(
    safkaShippingFee + Number(shippingSettings.shippingMarkup),
  );

  const { data: products, error } = await admin
    .from("products")
    .select(
      "id, name, price, cost_price, stock, is_published, status, safka_product_id, commission, variants, shipping_included, shipping_fold",
    )
    .in("id", ids);

  if (error) {
    throw new Error("Could not load products");
  }

  // Authoritative variants: most products have none stored locally, so fetch
  // from Safka (and persist) before deciding whether the customer had to
  // choose. A selected variant missing from the stored list forces one
  // refresh in case the sync is stale.
  const persistVariants = async (productId: string, variants: unknown) => {
    await admin.from("products").update({ variants: variants as never }).eq("id", productId);
  };
  const ensuredProducts = await Promise.all(
    (products ?? []).map(async (product) => {
      const selected = requested.find(
        (item) => item.productId === product.id && item.variantId,
      )?.variantId;
      const stored = parseProductVariants(product.variants);
      const stale = Boolean(selected && !stored.some((v) => v.id === selected));
      return ensureProductVariants(product, persistVariants, stale);
    }),
  );

  const { rows, subtotal } = buildOrderLines(requested, ensuredProducts);

  // Bundle offer: customer total is fixed (shipping included once), so the
  // stored subtotal is total minus this governorate's shipping fee, and the
  // line price is that subtotal split per chair. Commission is exact:
  // total - cost x qty - Safka shipping (once).
  let totals = computeOrderTotals(subtotal, shippingFee);
  let commissionTotal: number | null = null;

  // Free-shipping carts: when EVERY line has shipping folded into its
  // displayed price, the customer was promised that fixed price ("السعر اللي
  // شايفه هو اللي هتدفعه"). Charge exactly the displayed total even when
  // this governorate's real Safka fee (85-110) exceeds the folded amount;
  // the difference comes out of commission, never added to the customer.
  // (Before this, base 464 + 110 shipping charged 574 for a chair
  // advertised at 549 including shipping.)
  const productByIdEarly = new Map(ensuredProducts.map((p) => [p.id, p]));
  const foldedLines = rows.map((row) => {
    const product = productByIdEarly.get(row.product_id);
    return {
      price: row.price,
      fold: shippingFoldApplied(product?.shipping_included, product?.shipping_fold),
      included: product?.shipping_included === true,
      qty: row.quantity,
      cost: Number(product?.cost_price ?? 0),
    };
  });
  if (
    !input.chairOffer &&
    allLinesFolded(foldedLines.map((line) => line.included)) &&
    foldedLines.every((line) => line.fold > 0)
  ) {
    totals = computeFoldedOrderTotals(foldedLines, shippingFee);
    const costTotal = foldedLines.reduce(
      (sum, line) => sum + line.cost * line.qty,
      0,
    );
    commissionTotal = foldedOrderCommission(
      totals.total,
      costTotal,
      safkaShippingFee,
    );
  }

  if (input.chairOffer && chairOfferQty !== undefined) {
    const offerTotal = chairOfferTotal(chairOfferQty);
    const offerSubtotal = roundMoney(offerTotal - shippingFee);
    rows[0].price = roundMoney(offerSubtotal / chairOfferQty);
    totals = { subtotal: offerSubtotal, shippingFee, total: offerTotal };
    const chair = ensuredProducts.find((product) => product.id === CHAIR_PRODUCT_ID);
    const unitCost = Number(chair?.cost_price ?? 225);
    commissionTotal = chairOfferCommission(offerTotal, chairOfferQty, unitCost, safkaShippingFee);
  }

  const orderRow: TablesInsert<"orders"> = {
    customer_name: customerName,
    phone,
    country,
    city: city.name,
    city_id: city.id,
    governorate: governorateName,
    shipping_governorate: shippingGovernorate,
    address,
    subtotal: totals.subtotal,
    shipping_fee: totals.shippingFee,
    total: totals.total,
    status: "pending",
    attribution: input.attribution ?? null,
    idempotency_key: input.idempotencyKey ?? null,
    purchase_event_id: randomUUID(),
  };

  let { data: created, error: orderError } = await admin
    .from("orders")
    .insert(orderRow)
    .select("id")
    .single();

  if ((orderError || !created?.id) && orderRow.attribution) {
    // Attribution must never cost an order (e.g. column not migrated yet in
    // some environment): the failed insert wrote no row, so retry without it.
    console.error("[orders] insert with attribution failed, retrying without:", orderError?.message);
    ({ data: created, error: orderError } = await admin
      .from("orders")
      .insert({ ...orderRow, attribution: null })
      .select("id")
      .single());
  }

  if (orderError || !created?.id) {
    // Concurrent double-submit: the unique idempotency index rejected the
    // second insert. Return the winner instead of erroring the customer.
    if (input.idempotencyKey) {
      const existing = await findOrderByIdempotencyKey(admin, input.idempotencyKey);
      if (existing) return existing;
    }
    throw new Error("Could not create order");
  }

  const orderId = created.id;

  const itemRows = rows.map((row) => ({ ...row, order_id: orderId }));
  const { error: itemsError } = await admin.from("order_items").insert(itemRows);

  if (itemsError) {
    // The order row is already persisted and the customer must not see an
    // error or retry into a duplicate. Log loudly and continue: Safka lines
    // are built from the priced rows below, and the Telegram alert still
    // reaches the merchant with the admin link.
    console.error("[orders] order_items insert failed for", orderId, itemsError.message);
  }

  // Best-effort forwarding to Safka. The checkout path (mode "checkout") is
  // deliberately gated on BOTH SAFKA_ORDERS_ENABLED and SAFKA_AUTO_FORWARD, so
  // enabling the admin's manual "إرسال إلى سافكا" button can never cause
  // automatic sends. Never fails the local order; when not allowed, the exact
  // payload that would be sent is logged (no secrets).
  const productById = new Map(ensuredProducts.map((product) => [product.id, product]));
  const safkaLines: SafkaOrderLineInput[] = await resolveSafkaLines(
    rows.map((row) => ({
      product: productById.get(row.product_id),
      quantity: row.quantity,
      safkaPropertyId: row.safka_property_id,
    })),
    persistVariants,
  );

  let safkaAlert: "sent" | "failed" | "not_sent" = "not_sent";
  let safkaOrderId: string | null = null;
  try {
    const outcome = await sendSafkaOrder(
      {
        clientName: customerName,
        phone,
        address,
        cityId: city.id,
        shippingGovernorate,
        total: totals.total,
        note: "",
        commissionTotal,
        lines: safkaLines,
      },
      { mode: "checkout" },
    );
    const attemptedAt = new Date().toISOString();
    if (outcome.sent) {
      safkaAlert = "sent";
      safkaOrderId = outcome.safkaOrderId;
      await admin
        .from("orders")
        .update({
          safka_order_id: outcome.safkaOrderId,
          safka_send_status: "sent",
          safka_send_error: null,
          safka_send_attempted_at: attemptedAt,
        })
        .eq("id", orderId);
    } else {
      // Attempted-and-rejected (e.g. Safka blocks the phone) and gate-off
      // dry-runs both need the manual fallback + internal alert. The exact
      // reason is stored for admin only; the customer sees success either way.
      safkaAlert = "failed";
      const reason = outcome.dryRun
        ? "التحويل التلقائي غير مفعّل في إعدادات الخادم (SAFKA_ORDERS_ENABLED / SAFKA_AUTO_FORWARD)"
        : (outcome.error ?? "رفضت صفقة استلام الطلب");
      await admin
        .from("orders")
        .update({
          safka_send_status: "failed",
          safka_send_error: reason,
          safka_send_attempted_at: attemptedAt,
        })
        .eq("id", orderId);
    }
  } catch (error) {
    safkaAlert = "failed";
    await admin
      .from("orders")
      .update({
        safka_send_status: "failed",
        safka_send_error: error instanceof Error ? error.message : "فشل التحويل التلقائي لصفقة",
        safka_send_attempted_at: new Date().toISOString(),
      })
      .eq("id", orderId)
      .then(() => undefined, () => undefined);
  }

  // New-order alert (Telegram) AFTER the Safka attempt, so one message
  // tells the merchant the order arrived AND whether it reached Safka or
  // needs manual sending now. Best-effort — never fails the checkout, and
  // skipped (with a log) when Telegram is not configured.
  try {
    await sendNewOrderTelegramAlert({
      orderId,
      customerName,
      phone,
      governorate: governorateName,
      city: city.name || "—",
      total: totals.total,
      safka: safkaAlert,
      safkaOrderId,
      source: attributionLabel(input.attribution),
    });
  } catch {
    // Alerts are best-effort; the local order is already persisted.
  }

  return {
    orderId,
    eventId: orderRow.purchase_event_id as string,
    subtotal: totals.subtotal,
    shippingFee: totals.shippingFee,
    total: totals.total,
    currency: "EGP",
    items: rows.map((row) => ({
      productId: row.product_id,
      qty: row.quantity,
      price: row.price,
    })),
  };
}
async function findOrderByIdempotencyKey(
  admin: ReturnType<typeof createAdminClient>,
  idempotencyKey: string,
): Promise<CreateOrderResult | null> {
  const { data: order } = await admin
    .from("orders")
    .select("id, subtotal, shipping_fee, total, purchase_event_id")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (!order) return null;
  const { data: items } = await admin
    .from("order_items")
    .select("product_id, quantity, price")
    .eq("order_id", order.id);
  return {
    orderId: order.id,
    eventId: order.purchase_event_id ?? order.id,
    subtotal: Number(order.subtotal),
    shippingFee: Number(order.shipping_fee),
    total: Number(order.total),
    currency: "EGP",
    items: (items ?? []).map((item) => ({
      productId: item.product_id ?? "",
      qty: item.quantity,
      price: Number(item.price),
    })),
    duplicate: true,
  };
}

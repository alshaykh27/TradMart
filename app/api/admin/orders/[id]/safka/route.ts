import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSafkaOrdersEnabled, sendSafkaOrder } from "@/lib/safka/orders";
import { resolveSafkaPropertyId } from "@/lib/safka/order-payload";
import {
  CHAIR_PRODUCT_ID,
  chairOfferCommission,
  isChairOfferOrder,
} from "@/lib/orders/chair-offer";
import { foldedOrderCommission } from "@/lib/orders/pricing";
import { allLinesFolded } from "@/lib/products/pricing";

/**
 * POST /api/admin/orders/[id]/safka — deliberately-manual forwarding of ONE
 * order to Safka, using the exact same payload builder as the checkout.
 *
 * Safety rails:
 *   - the action only exists when SAFKA_ORDERS_ENABLED === "true" (gate
 *     re-checked here, never trusted from the client)
 *   - never automatic: the merchant clicks the button per order
 *   - on success the returned Safka order id is stored on our order row
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "غير مصرح" }, { status: 401 });
  }

  if (!isSafkaOrdersEnabled()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "الإرسال إلى سافكا معطّل — فعِّل SAFKA_ORDERS_ENABLED=true ثم أعد المحاولة",
      },
      { status: 409 },
    );
  }

  const { id } = await context.params;
  const admin = createAdminClient();

  const { data: order, error: orderError } = await admin
    .from("orders")
    .select(
      "id, customer_name, phone, address, city_id, shipping_governorate, subtotal, shipping_fee, total, safka_order_id",
    )
    .eq("id", id)
    .maybeSingle();

  if (orderError || !order || !order.shipping_governorate) {
    return NextResponse.json(
      { ok: false, error: "الطلب غير موجود أو بلا محافظة إرسال" },
      { status: 404 },
    );
  }

  // Never send the same order to Safka twice: an order that already carries
  // a Safka id was forwarded (automatically or manually) and re-sending
  // would duplicate it at Safka.
  if (order.safka_order_id) {
    return NextResponse.json(
      {
        ok: false,
        error: `تم إرساله مسبقًا — رقم الأمر: ${order.safka_order_id}`,
        safkaOrderId: order.safka_order_id,
      },
      { status: 409 },
    );
  }

  const { data: items, error: itemsError } = await admin
    .from("order_items")
    .select("product_id, quantity")
    .eq("order_id", id)
    .order("id");

  if (itemsError || !items || items.length === 0) {
    return NextResponse.json(
      { ok: false, error: "الطلب بلا عناصر" },
      { status: 422 },
    );
  }

  const productIds = [
    ...new Set(
      items
        .map((item) => item.product_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const { data: products, error: productsError } = await admin
    .from("products")
    .select(
      "id, name, cost_price, safka_product_id, commission, variants, shipping_included",
    )
    .in("id", productIds);

  if (productsError || !products) {
    return NextResponse.json(
      { ok: false, error: "تعذّر تحميل المنتجات" },
      { status: 502 },
    );
  }

  const productById = new Map(products.map((product) => [product.id, product]));

  const lines = items.map((item) => {
    const product = item.product_id ? productById.get(item.product_id) : undefined;
    return {
      safkaProductId: product?.safka_product_id ?? null,
      safkaPropertyId: resolveSafkaPropertyId(product?.variants),
      quantity: item.quantity,
      commission: product?.commission == null ? null : Number(product.commission),
    };
  });

  // Bundle-offer orders (/lp/chair) carry a discounted total, so commission
  // must be total - cost x qty - Safka shipping (once), never per-unit
  // commission x qty. Detected from the stored total + quantity.
  let commissionTotal: number | null = null;
  const onlyItem = items.length === 1 ? items[0] : null;
  if (
    onlyItem &&
    onlyItem.product_id === CHAIR_PRODUCT_ID &&
    isChairOfferOrder(Number(order.total), onlyItem.quantity)
  ) {
    const { data: governorateRow } = await admin
      .from("governorate_pricing")
      .select("safka_shipping_fee")
      .eq("governorate_id", order.shipping_governorate)
      .maybeSingle();
    const safkaShippingFee = Number(
      governorateRow?.safka_shipping_fee ?? order.shipping_fee ?? 85,
    );
    const chair = productById.get(CHAIR_PRODUCT_ID);
    commissionTotal = chairOfferCommission(
      Number(order.total),
      onlyItem.quantity,
      Number(chair?.cost_price ?? 225),
      safkaShippingFee,
    );
  } else if (
    allLinesFolded(
      items.map(
        (item) =>
          item.product_id
            ? productById.get(item.product_id)?.shipping_included === true
            : false,
      ),
    )
  ) {
    // Free-shipping (folded) order: customer total is fixed at the
    // advertised price, so commission is total - cost - real shipping.
    // Per-unit commission x qty would overstate it for far governorates
    // (e.g. chair 549 total, 110 shipping: 214, not 239).
    const { data: governorateRow } = await admin
      .from("governorate_pricing")
      .select("safka_shipping_fee")
      .eq("governorate_id", order.shipping_governorate)
      .maybeSingle();
    const safkaShippingFee = Number(
      governorateRow?.safka_shipping_fee ?? order.shipping_fee ?? 85,
    );
    const costTotal = items.reduce((sum, item) => {
      const product = item.product_id
        ? productById.get(item.product_id)
        : undefined;
      return sum + Number(product?.cost_price ?? 0) * item.quantity;
    }, 0);
    commissionTotal = foldedOrderCommission(
      Number(order.total),
      costTotal,
      safkaShippingFee,
    );
  }

  const outcome = await sendSafkaOrder(
    {
      clientName: order.customer_name,
      phone: order.phone,
      address: order.address,
      // The stored Safka id, never the display name: `city` is cast to a
      // Number server-side. Orders saved before Phase 10 have NULL here, so
      // the field is simply omitted for them.
      cityId: order.city_id,
      shippingGovernorate: order.shipping_governorate,
      total: Number(order.total),
      note: "",
      commissionTotal,
      lines,
    },
    { mode: "admin" },
  );

  // Only a successful, acknowledged send is recorded; a failed one leaves the
  // order untouched (status stays pending) so the merchant can retry.
  if (outcome.sent && outcome.safkaOrderId) {
    await admin
      .from("orders")
      .update({ safka_order_id: outcome.safkaOrderId })
      .eq("id", id);
  }

  return NextResponse.json(
    {
      ok: outcome.sent,
      safkaOrderId: outcome.sent ? outcome.safkaOrderId : null,
      safkaStatus: outcome.safkaStatus,
      httpStatus: outcome.httpStatus,
      response: outcome.response,
      payload: outcome.payload,
      warnings: outcome.warnings,
      error: outcome.sent ? undefined : outcome.error,
    },
    { status: outcome.sent ? 200 : 502 },
  );
}
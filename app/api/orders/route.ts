import { after, NextResponse } from "next/server";
import { createOrder, OrderValidationError } from "@/lib/orders/create";
import { orderRequestSchema, isHoneypotFilled } from "@/lib/orders/schema";
import { checkRateLimit, getClientIp } from "@/lib/orders/rate-limit";
import { buildMetaUserData } from "@/lib/marketing/payloads";
import { sendServerMarketingEvent } from "@/lib/marketing/server-events";
import { logOrdersPost } from "@/lib/orders/post-log";
import { sanitizeAttribution } from "@/lib/orders/attribution";
import {
  ORDER_RATE_LIMIT_MESSAGE,
  ORDER_RETRY_MESSAGE,
  safeCustomerError,
} from "@/lib/orders/customer-message";

// Per-IP sliding window. In-memory by design (see lib/orders/rate-limit.ts).
const RATE_LIMIT = { limit: 10, windowMs: 60_000 };

/**
 * POST /api/orders — place a cash-on-delivery order.
 *
 * The payload carries only customer details + { productId, qty } line items.
 * Prices are never accepted from the browser; lib/orders/create re-prices
 * everything from the DB.
 *
 * On success this also fires the server half of the Purchase event (Meta
 * Conversions API + TikTok Events API) using the SAME eventId that is returned
 * to the browser, so the two halves deduplicate into a single conversion. The
 * send is best-effort and cannot fail an order that is already persisted.
 */
export async function POST(request: Request) {
  const startedAt = Date.now();
  const ip = getClientIp(request);
  const rate = checkRateLimit(`orders:${ip}`, RATE_LIMIT);
  if (!rate.allowed) {
    logOrdersPost({
      outcome: "rate_limited",
      status: 429,
      reason: "rate_limit",
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json(
      { ok: false, error: ORDER_RATE_LIMIT_MESSAGE },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    logOrdersPost({
      outcome: "invalid_json",
      status: 400,
      reason: "invalid_json",
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json({ ok: false, error: ORDER_RETRY_MESSAGE }, { status: 400 });
  }

  const parsed = orderRequestSchema.safeParse(body ?? {});
  if (!parsed.success) {
    const message = safeCustomerError(parsed.error.issues[0]?.message);
    logOrdersPost({
      outcome: "validation_rejected",
      status: 422,
      reason: "schema_validation",
      // Field name only (e.g. "phone") — never the submitted value.
      field: parsed.error.issues[0]?.path.join(".") || undefined,
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json({ ok: false, error: message }, { status: 422 });
  }

  // Honeypot: a bot that autofills every field gets a fake success so it never
  // learns the trick, while no order is created. No tracking event either —
  // there is no order to attribute.
  if (isHoneypotFilled(parsed.data.website)) {
    logOrdersPost({
      outcome: "honeypot",
      status: 201,
      reason: "honeypot",
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json({ ok: true, id: null, total: 0 }, { status: 201 });
  }

  try {
    const order = await createOrder({
      customerName: parsed.data.customerName,
      phone: parsed.data.phone,
      country: parsed.data.country,
      cityId: parsed.data.cityId || null,
      shippingGovernorate: parsed.data.shippingGovernorate,
      address: parsed.data.address,
      items: parsed.data.items,
      chairOffer: parsed.data.offer === "chair",
      idempotencyKey: parsed.data.idempotencyKey,
      attribution:
        parsed.data.attribution ??
        sanitizeAttribution({ referrer: request.headers.get("referer") ?? undefined }) ??
        undefined,
    });

    // Best-effort, but scheduled with after(): a bare floating promise can
    // be frozen/killed when the serverless response returns, silently
    // dropping the server Purchase. after() keeps the invocation alive
    // until the send settles without delaying the customer's response.
    // An idempotent replay must not re-fire the server Purchase; the
    // original attempt already sent it with this same eventId.
    if (!order.duplicate) after(() =>
      sendPurchaseEvent(
      {
        orderId: order.orderId,
        eventId: order.eventId,
        total: order.total,
        currency: order.currency,
        items: order.items,
        phone: parsed.data.phone,
        customerName: parsed.data.customerName,
      },
        request,
        ip,
      ).catch(() => {
        // sendServerMarketingEvent already logs; never surface this.
      }),
    );

    logOrdersPost({
      outcome: "success",
      status: 201,
      orderId: order.orderId,
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json(
      { ok: true, id: order.orderId, total: order.total, eventId: order.eventId },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof OrderValidationError) {
      logOrdersPost({
        outcome: "validation_rejected",
        status: 422,
        reason: "order_validation",
        durationMs: Date.now() - startedAt,
      });
      return NextResponse.json(
        { ok: false, error: safeCustomerError(error.message) },
        { status: 422 },
      );
    }
    if (error instanceof Error) {
      logOrdersPost({
        outcome: "server_error",
        status: 502,
        reason: "order_create_failed",
        errorName: error.name,
        durationMs: Date.now() - startedAt,
      });
      return NextResponse.json({ ok: false, error: ORDER_RETRY_MESSAGE }, { status: 502 });
    }
    logOrdersPost({
      outcome: "server_error",
      status: 500,
      reason: "unknown_error",
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json({ ok: false, error: ORDER_RETRY_MESSAGE }, { status: 500 });
  }
}

async function sendPurchaseEvent(
  order: {
    orderId: string;
    eventId: string;
    total: number;
    currency: "EGP";
    items: { productId: string; qty: number }[];
    phone: string;
    customerName: string;
  },
  request: Request,
  ip: string,
): Promise<void> {
  const numItems = order.items.reduce((sum, item) => sum + item.qty, 0);

  await sendServerMarketingEvent({
    eventName: "Purchase",
    eventId: order.eventId,
    eventSourceUrl: eventSourceUrl(request),
    currency: order.currency,
    value: order.total,
    numItems,
    contentIds: order.items.map((item) => item.productId),
    // Phone and name are SHA-256 hashed by buildMetaUserData; the raw values
    // are not sent. TikTok receives no user data at all.
    userData: buildMetaUserData({
      phone: order.phone,
      customerName: order.customerName,
      ip,
      userAgent: request.headers.get("user-agent"),
      fbc: cookieValue(request, "_fbc"),
      fbp: cookieValue(request, "_fbp"),
    }),
  });
}

/** Meta requires event_source_url for website events; never send it empty. */
function eventSourceUrl(request: Request): string {
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      return new URL(referer).toString();
    } catch {
      // fall through to the request origin
    }
  }
  try {
    return new URL("/lp/chair", request.url).toString();
  } catch {
    return "https://trad-mart.vercel.app/lp/chair";
  }
}

function cookieValue(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return rest.join("=");
      }
    }
  }
  return null;
}

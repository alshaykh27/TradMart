import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import type { Json } from "@/types/database";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseOrderHook, decideOrderHook } from "@/lib/safka/order-hook";
import { checkRateLimit, getClientIp } from "@/lib/orders/rate-limit";

/**
 * Safka orderHook: order status updates (preparing/shipped/delivered/
 * cancelled/returned) pushed by Safka to the orderHook URL configured on
 * the marketer's API key. Docs:
 * https://public-api-docs.safka-eg.com/integration-flow
 *
 * Safka documents no signature for this hook, so — exactly like the
 * product hook — the URL carries the shared WEBHOOK_SECRET token, either
 * as a path segment (/api/webhooks/safka/orders/<token>) or ?token=.
 * The orderHook configured in Safka must therefore be this URL WITH the
 * token. Defence in depth: strict documented payload shape, known
 * status values only, the safka_order_id must already exist locally,
 * the payload total must match the stored total, and duplicate/stale
 * events are ignored (see lib/safka/order-hook.ts).
 */

const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;

const WEBHOOK_RATE_LIMIT = { limit: 120, windowMs: 60_000 };

function secretMatches(token: string | undefined, expected: string | undefined): boolean {
  if (!token || !expected) return false;
  const candidate = token.trim();
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(expected));
}

async function extractToken(
  request: Request,
  segments: string[] | undefined,
): Promise<string | undefined> {
  const queryToken = new URL(request.url).searchParams.get("token");
  if (queryToken) return queryToken;
  const raw = segments && segments.length > 0 ? segments[0] : undefined;
  if (!raw) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token?: string[] }> },
) {
  const rate = checkRateLimit(`safka-order-webhook:${getClientIp(request)}`, WEBHOOK_RATE_LIMIT);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many requests" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  try {
    const { token: segments } = await context.params;
    const token = await extractToken(request, segments);
    if (!secretMatches(token, WEBHOOK_SECRET)) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const rawBody = await request.text();
    if (!rawBody) {
      return NextResponse.json({ ok: false, error: "Empty body" }, { status: 400 });
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
    }

    const event = parseOrderHook(payload);
    if (!event) {
      return NextResponse.json({ ok: false, error: "Unrecognized payload shape" }, { status: 422 });
    }

    const admin = createAdminClient();

    const { data: order, error: lookupError } = await admin
      .from("orders")
      .select("id, status, total, safka_status, safka_status_updated_at")
      .eq("safka_order_id", event.safkaOrderId)
      .maybeSingle();

    if (lookupError) {
      return NextResponse.json({ ok: false, error: "Could not load order" }, { status: 502 });
    }
    if (!order) {
      // Not one of ours (e.g. created by hand inside Safka). Nothing to sync.
      return NextResponse.json({ ok: true, ignored: "unknown_order" });
    }

    const decision = decideOrderHook({
      currentStatus: order.status,
      currentSafkaStatus: order.safka_status,
      currentSafkaUpdatedAt: order.safka_status_updated_at,
      currentTotal: Number(order.total),
      event,
    });

    // Sanitized audit log: never store the customer's name/phone from the
    // payload, only the sync-relevant fields.
    await admin.from("webhook_logs").insert({
      payload: {
        kind: "safka_order_hook",
        safka_order_id: event.safkaOrderId,
        safka_status: event.safkaStatus,
        previous_safka_status: event.previousSafkaStatus,
        mapped_status: event.status,
        total: event.total,
        commission: event.commission,
        updated_at: event.updatedAt,
        rejection_reason: event.rejectionReason,
        decision: decision.action === "apply" ? "applied" : decision.reason,
        order_id: order.id,
      } as Json,
    });

    if (decision.action === "ignore") {
      return NextResponse.json({ ok: true, ignored: decision.reason });
    }

    const update: {
      status: string;
      safka_status: string;
      safka_status_updated_at: string | null;
      safka_commission?: number;
    } = {
      status: decision.status,
      safka_status: event.safkaStatus,
      safka_status_updated_at: event.updatedAt,
    };
    if (event.commission !== null) update.safka_commission = event.commission;

    const { error: updateError } = await admin
      .from("orders")
      .update(update)
      .eq("id", order.id);

    if (updateError) {
      return NextResponse.json({ ok: false, error: "Could not update order" }, { status: 502 });
    }

    return NextResponse.json({ ok: true, status: decision.status, safka_status: event.safkaStatus });
  } catch {
    return NextResponse.json({ ok: false, error: "Internal server error" }, { status: 500 });
  }
}

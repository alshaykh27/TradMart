/**
 * Safka "orderHook" webhook: parse + status mapping (pure, unit-tested).
 *
 * Documented at https://public-api-docs.safka-eg.com/integration-flow
 * ("Payload sent to orderHook"). Safka POSTs, fire-and-forget, on every
 * order status change for the marketer who owns the API key:
 *
 *   { "event": "order.status.updated",
 *     "order": { "_id", "status", "status_ar", "previous_status",
 *                "serial_number", "marketer", "client_name",
 *                "client_phone1", "total", "created_at", "updated_at",
 *                "customer_rejection_reason"? } }
 *
 * There is NO documented signature/HMAC for this hook, so the route
 * authenticates with the same shared secret token in the URL that the
 * product hook already uses (WEBHOOK_SECRET). Defence in depth here:
 * strict payload shape, known status values only, the order must already
 * exist locally under that exact safka_order_id, the documented total
 * must match the stored total when present, and stale/duplicate events
 * (updated_at not newer than the last one applied) are ignored.
 */

import type { OrderStatus } from "../orders/status.ts";

/** Every Safka order status value from the public docs. */
export const SAFKA_ORDER_STATUSES = [
  "pending",
  "preparing",
  "printing",
  "shipped",
  "available",
  "collected",
  "skip",
  "holding",
  "ask_to_exchange",
  "returned_exchange",
  "ask_to_return",
  "returned1",
  "returned2",
  "declined1",
  "declined2",
] as const;

export type SafkaOrderStatus = (typeof SAFKA_ORDER_STATUSES)[number];

/**
 * Safka status -> TradeMart status. TradeMart keeps a small vocabulary
 * (pending/confirmed/shipped/delivered/cancelled/returned); the exact
 * Safka value is stored alongside in orders.safka_status so no detail
 * is lost in the admin.
 *
 * - preparing/printing mean Safka accepted and is fulfilling the order,
 *   which is what "confirmed" means here.
 * - holding (مؤجل) is a pause after acceptance, not a step backwards.
 * - ask_to_exchange/ask_to_return happen while the parcel is with the
 *   courier/customer, so the order stays "shipped" until Safka reports
 *   the actual return.
 * - available = delivered to customer, collected = payment collected;
 *   both are "delivered" here.
 * - skip/returned* are returns, distinct from a pre-delivery cancel.
 */
export const SAFKA_TO_TRADEMART_STATUS: Record<SafkaOrderStatus, OrderStatus> = {
  pending: "pending",
  preparing: "confirmed",
  printing: "confirmed",
  shipped: "shipped",
  available: "delivered",
  collected: "delivered",
  skip: "returned",
  holding: "confirmed",
  ask_to_exchange: "shipped",
  returned_exchange: "returned",
  ask_to_return: "shipped",
  returned1: "returned",
  returned2: "returned",
  declined1: "cancelled",
  declined2: "cancelled",
};

export function isSafkaOrderStatus(value: unknown): value is SafkaOrderStatus {
  return (
    typeof value === "string" &&
    (SAFKA_ORDER_STATUSES as readonly string[]).includes(value)
  );
}

export type ParsedOrderHook = {
  safkaOrderId: string;
  safkaStatus: SafkaOrderStatus;
  status: OrderStatus;
  previousSafkaStatus: string | null;
  serialNumber: string | null;
  total: number | null;
  /** Only if Safka ever includes it; not in the documented payload. */
  commission: number | null;
  updatedAt: string | null;
  rejectionReason: { key: string; labelAr: string | null; type: string | null } | null;
};

type Recordish = Record<string, unknown>;

function isRecordish(value: unknown): value is Recordish {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function amount(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value * 100) / 100;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const num = Number(value.replace(/[^\d.-]/g, ""));
    if (Number.isFinite(num)) return Math.round(num * 100) / 100;
  }
  return null;
}

/**
 * Strict parse: anything that is not exactly the documented shape
 * returns null so the route can reject it without touching orders.
 */
export function parseOrderHook(payload: unknown): ParsedOrderHook | null {
  if (!isRecordish(payload)) return null;
  if (payload.event !== "order.status.updated") return null;
  const order = payload.order;
  if (!isRecordish(order)) return null;

  const safkaOrderId = text(order._id);
  if (!safkaOrderId) return null;
  if (!isSafkaOrderStatus(order.status)) return null;

  const updatedAtRaw = text(order.updated_at);
  const updatedAt =
    updatedAtRaw && !Number.isNaN(Date.parse(updatedAtRaw))
      ? new Date(updatedAtRaw).toISOString()
      : null;

  let rejectionReason: ParsedOrderHook["rejectionReason"] = null;
  if (isRecordish(order.customer_rejection_reason)) {
    const key = text(order.customer_rejection_reason.key);
    if (key) {
      rejectionReason = {
        key,
        labelAr: text(order.customer_rejection_reason.label_ar),
        type: text(order.customer_rejection_reason.type),
      };
    }
  }

  return {
    safkaOrderId,
    safkaStatus: order.status,
    status: SAFKA_TO_TRADEMART_STATUS[order.status],
    previousSafkaStatus: text(order.previous_status),
    serialNumber: text(order.serial_number),
    total: amount(order.total),
    commission: amount(order.commission ?? order.marketer_commission),
    updatedAt,
    rejectionReason,
  };
}

export type OrderHookDecision =
  | { action: "apply"; status: OrderStatus }
  | { action: "ignore"; reason: "duplicate" | "stale" | "total_mismatch" };

/**
 * Decide whether an incoming event may change the stored order.
 * Idempotent: re-delivering the same event is a no-op. Out-of-order
 * fire-and-forget deliveries cannot regress a newer state, because an
 * event whose updated_at is older than the last applied one is stale.
 * A total that disagrees with the stored order total means the payload
 * does not describe this order (or is forged) and is ignored.
 */
export function decideOrderHook(input: {
  currentStatus: string;
  currentSafkaStatus: string | null;
  currentSafkaUpdatedAt: string | null;
  currentTotal: number;
  event: ParsedOrderHook;
}): OrderHookDecision {
  const { event } = input;

  if (event.total !== null && Math.abs(event.total - input.currentTotal) > 0.01) {
    return { action: "ignore", reason: "total_mismatch" };
  }

  if (
    event.safkaStatus === input.currentSafkaStatus &&
    event.status === input.currentStatus
  ) {
    return { action: "ignore", reason: "duplicate" };
  }

  if (event.updatedAt && input.currentSafkaUpdatedAt) {
    const incoming = Date.parse(event.updatedAt);
    const applied = Date.parse(input.currentSafkaUpdatedAt);
    if (!Number.isNaN(incoming) && !Number.isNaN(applied) && incoming < applied) {
      return { action: "ignore", reason: "stale" };
    }
  }

  return { action: "apply", status: event.status };
}

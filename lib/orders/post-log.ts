/**
 * Structured outcome log for POST /api/orders.
 *
 * One JSON line per attempt so failed checkouts are visible in the server
 * logs instead of vanishing. Deliberately carries NO personal data: no
 * customer name, phone, or address — only the outcome, HTTP status, a
 * generic reason / failing field name, the order id on success, and how
 * long the request took.
 */

export type OrdersPostOutcome =
  | "success"
  | "validation_rejected"
  | "rate_limited"
  | "invalid_json"
  | "honeypot"
  | "server_error";

export type OrdersPostLogInput = {
  outcome: OrdersPostOutcome;
  status: number;
  durationMs: number;
  /** Generic, controlled reason code — never a raw error message. */
  reason?: string;
  /** Failing field name for validation rejections (name only, no value). */
  field?: string;
  /** Error class name for server errors (no message, which may echo input). */
  errorName?: string;
  orderId?: string;
};

export function buildOrdersPostLog(input: OrdersPostLogInput) {
  return {
    event: "orders_post",
    outcome: input.outcome,
    status: input.status,
    ...(input.reason ? { reason: input.reason } : {}),
    ...(input.field ? { field: input.field } : {}),
    ...(input.errorName ? { errorName: input.errorName } : {}),
    ...(input.orderId ? { orderId: input.orderId } : {}),
    durationMs: Math.max(0, Math.round(input.durationMs)),
  };
}

export function logOrdersPost(input: OrdersPostLogInput): void {
  const line = JSON.stringify(buildOrdersPostLog(input));
  if (input.status >= 500) {
    console.error(line);
  } else if (input.status >= 400) {
    console.warn(line);
  } else {
    console.info(line);
  }
}

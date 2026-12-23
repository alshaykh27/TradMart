/**
 * Hard timeouts for the best-effort outbound calls made while placing an
 * order (Safka forwarding and the Telegram alert).
 *
 * Both calls are awaited before the customer gets their response, so a hung
 * upstream must never hang the checkout form: each fetch gets an
 * AbortSignal that fires after a few seconds, the failure is caught by the
 * caller, and the already-persisted local order still succeeds.
 */

/** Safka order forwarding (POST /api/v1/public/orders). */
export const SAFKA_ORDER_TIMEOUT_MS = 5_000;

/** Telegram new-order alert (sendMessage). */
export const TELEGRAM_ALERT_TIMEOUT_MS = 3_000;

export function timeoutSignal(timeoutMs: number): AbortSignal {
  return AbortSignal.timeout(timeoutMs);
}

/**
 * True when a fetch failed because our timeout signal fired
 * (AbortSignal.timeout rejects with a "TimeoutError"; "AbortError" is the
 * older/generic name for the same thing).
 */
export function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

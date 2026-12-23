/**
 * Customer-facing order messages.
 *
 * Mohamed's rule: a customer must never see a technical, English, or raw
 * server error. Field guidance stays clear Arabic under the field; any
 * server/network/Safka/Telegram failure collapses to one simple Arabic
 * retry message with no technical detail.
 */

export const ORDER_RETRY_MESSAGE =
  "حصلت مشكلة بسيطة وطلبك ما اتبعتش، راجع بياناتك وحاول تاني";
export const ORDER_RATE_LIMIT_MESSAGE =
  "محاولات كتير في وقت قصير، استنى دقيقة وحاول تاني";

const ARABIC = /[\u0600-\u06FF]/;

/**
 * Returns `message` only when it is already Arabic customer guidance;
 * anything else (English, raw server text, empty, non-string) becomes the
 * generic Arabic retry message. Used by the landing and cart forms so a
 * future server change can never leak a technical string to the customer.
 */
export function safeCustomerError(
  message: unknown,
  fallback: string = ORDER_RETRY_MESSAGE,
): string {
  if (typeof message === "string" && ARABIC.test(message)) return message;
  return fallback;
}

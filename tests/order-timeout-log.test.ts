import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  SAFKA_ORDER_TIMEOUT_MS,
  TELEGRAM_ALERT_TIMEOUT_MS,
  isTimeoutError,
  timeoutSignal,
} from "../lib/fetch-timeout.ts";
import { buildOrdersPostLog } from "../lib/orders/post-log.ts";

describe("outbound fetch timeouts", () => {
  it("bounds Safka at 5s and Telegram at 3s", () => {
    assert.equal(SAFKA_ORDER_TIMEOUT_MS, 5_000);
    assert.equal(TELEGRAM_ALERT_TIMEOUT_MS, 3_000);
  });

  it("aborts a hung request with a recognizable timeout error", async () => {
    const signal = timeoutSignal(20);
    const hung = new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
    });
    // Keep the event loop alive long enough for the abort timer to fire.
    const guard = new Promise((_, reject) => {
      setTimeout(() => reject(new Error("signal never aborted")), 1_000);
    });
    await assert.rejects(Promise.race([hung, guard]), (error: unknown) =>
      isTimeoutError(error),
    );
  });

  it("does not misclassify ordinary errors as timeouts", () => {
    assert.equal(isTimeoutError(new Error("boom")), false);
    assert.equal(isTimeoutError("TimeoutError"), false);
    assert.equal(isTimeoutError(null), false);
  });
});

describe("POST /api/orders outcome log", () => {
  it("logs success with order id and rounded duration, no personal data", () => {
    const line = buildOrdersPostLog({
      outcome: "success",
      status: 201,
      orderId: "order-123",
      durationMs: 123.6,
    });
    assert.deepEqual(line, {
      event: "orders_post",
      outcome: "success",
      status: 201,
      orderId: "order-123",
      durationMs: 124,
    });
    const serialized = JSON.stringify(line);
    for (const key of ["customerName", "phone", "address"]) {
      assert.equal(serialized.includes(key), false);
    }
  });

  it("logs validation rejections with field name only", () => {
    assert.deepEqual(
      buildOrdersPostLog({
        outcome: "validation_rejected",
        status: 422,
        reason: "schema_validation",
        field: "phone",
        durationMs: 5,
      }),
      {
        event: "orders_post",
        outcome: "validation_rejected",
        status: 422,
        reason: "schema_validation",
        field: "phone",
        durationMs: 5,
      },
    );
  });

  it("logs server errors with error class name, never the message", () => {
    const line = buildOrdersPostLog({
      outcome: "server_error",
      status: 502,
      reason: "order_create_failed",
      errorName: "Error",
      durationMs: -1,
    });
    assert.equal(line.durationMs, 0);
    assert.equal("message" in line, false);
  });
});

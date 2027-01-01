import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  SAFKA_ORDER_STATUSES,
  SAFKA_TO_TRADEMART_STATUS,
  parseOrderHook,
  decideOrderHook,
} from "../lib/safka/order-hook.ts";

function payload(status: string, extra: Record<string, unknown> = {}) {
  return {
    event: "order.status.updated",
    order: {
      _id: "6b2bd65ca619046374d0064e",
      status,
      status_ar: "في الشحن",
      previous_status: "preparing",
      serial_number: "sk-test",
      total: 999,
      created_at: "2026-12-23T10:00:00.000Z",
      updated_at: "2026-12-24T12:00:00.000Z",
      ...extra,
    },
  };
}

describe("safka order status mapping", () => {
  it("covers every documented Safka status", () => {
    assert.equal(SAFKA_ORDER_STATUSES.length, 15);
    for (const status of SAFKA_ORDER_STATUSES) {
      assert.ok(SAFKA_TO_TRADEMART_STATUS[status], status);
    }
  });

  it("maps the lifecycle onto TradeMart statuses", () => {
    assert.equal(SAFKA_TO_TRADEMART_STATUS.pending, "pending");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.preparing, "confirmed");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.printing, "confirmed");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.holding, "confirmed");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.shipped, "shipped");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.available, "delivered");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.collected, "delivered");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.declined1, "cancelled");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.declined2, "cancelled");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.skip, "returned");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.returned1, "returned");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.returned2, "returned");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.returned_exchange, "returned");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.ask_to_return, "shipped");
    assert.equal(SAFKA_TO_TRADEMART_STATUS.ask_to_exchange, "shipped");
  });
});

describe("parseOrderHook", () => {
  it("parses the documented payload", () => {
    const parsed = parseOrderHook(payload("shipped"));
    assert.ok(parsed);
    assert.equal(parsed.safkaOrderId, "6b2bd65ca619046374d0064e");
    assert.equal(parsed.safkaStatus, "shipped");
    assert.equal(parsed.status, "shipped");
    assert.equal(parsed.total, 999);
    assert.equal(parsed.commission, null);
    assert.equal(parsed.updatedAt, "2026-12-24T12:00:00.000Z");
  });

  it("keeps rejection reason and commission when present", () => {
    const parsed = parseOrderHook(
      payload("declined1", {
        commission: 464,
        customer_rejection_reason: {
          key: "denied_order",
          label_ar: "العميل بيقول ما طلبتش حاجة",
          type: "cancel",
        },
      }),
    );
    assert.ok(parsed);
    assert.equal(parsed.status, "cancelled");
    assert.equal(parsed.commission, 464);
    assert.equal(parsed.rejectionReason?.key, "denied_order");
  });

  it("rejects unknown shapes and statuses", () => {
    assert.equal(parseOrderHook(null), null);
    assert.equal(parseOrderHook({}), null);
    assert.equal(parseOrderHook({ event: "product.updated", order: {} }), null);
    assert.equal(parseOrderHook(payload("whatever")), null);
    assert.equal(parseOrderHook({ event: "order.status.updated", order: { status: "shipped" } }), null);
  });
});

describe("decideOrderHook", () => {
  const base = {
    currentStatus: "pending",
    currentSafkaStatus: null,
    currentSafkaUpdatedAt: null,
    currentTotal: 999,
  };

  it("applies a fresh event", () => {
    const event = parseOrderHook(payload("available"))!;
    assert.deepEqual(decideOrderHook({ ...base, event }), {
      action: "apply",
      status: "delivered",
    });
  });

  it("ignores a duplicate delivery (idempotent)", () => {
    const event = parseOrderHook(payload("shipped"))!;
    const decision = decideOrderHook({
      ...base,
      currentStatus: "shipped",
      currentSafkaStatus: "shipped",
      currentSafkaUpdatedAt: event.updatedAt,
      event,
    });
    assert.deepEqual(decision, { action: "ignore", reason: "duplicate" });
  });

  it("ignores a stale out-of-order event", () => {
    const event = parseOrderHook(payload("shipped"))!;
    const decision = decideOrderHook({
      ...base,
      currentStatus: "delivered",
      currentSafkaStatus: "available",
      currentSafkaUpdatedAt: "2026-12-26T12:00:00.000Z",
      event,
    });
    assert.deepEqual(decision, { action: "ignore", reason: "stale" });
  });

  it("ignores a payload whose total does not match the stored order", () => {
    const event = parseOrderHook(payload("available", { total: 549 }))!;
    assert.deepEqual(decideOrderHook({ ...base, event }), {
      action: "ignore",
      reason: "total_mismatch",
    });
  });

  it("allows Safka to reverse a status with a newer event", () => {
    const event = parseOrderHook(
      payload("preparing", { updated_at: "2026-12-27T12:00:00.000Z" }),
    )!;
    const decision = decideOrderHook({
      ...base,
      currentStatus: "shipped",
      currentSafkaStatus: "shipped",
      currentSafkaUpdatedAt: "2026-12-24T12:00:00.000Z",
      event,
    });
    assert.deepEqual(decision, { action: "apply", status: "confirmed" });
  });
});

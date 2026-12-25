import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildOrderLines, OrderValidationError } from "../lib/orders/lines.ts";
import { parseProductVariants, requiresVariantChoice } from "../lib/products/variants.ts";
import { orderRequestSchema } from "../lib/orders/schema.ts";

const variants = [
  { _id: "red", key: "أحمر", value: 3, is_available: true },
  { _id: "blue", key: "أزرق", value: 1, is_available: true },
  { _id: "gone", key: "أخضر", value: 0, is_available: false },
];

function product(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    name: "منتج",
    price: 100,
    stock: 4,
    is_published: true,
    status: "active",
    variants,
    ...overrides,
  };
}

describe("variants + stock", () => {
  it("parses Safka properties and requires choice only when >1 available", () => {
    assert.equal(parseProductVariants(variants).length, 3);
    assert.equal(requiresVariantChoice(variants), true);
    assert.equal(requiresVariantChoice([variants[0]]), false);
  });

  it("rejects a multi-variant order without a choice, in Arabic", () => {
    assert.throws(
      () => buildOrderLines([{ productId: "p1", qty: 1 }], [product()]),
      (e: unknown) => e instanceof OrderValidationError && /اختر اللون/.test(e.message),
    );
  });

  it("carries the chosen property and label into the order line", () => {
    const { rows } = buildOrderLines(
      [{ productId: "p1", qty: 2, variantId: "red" }],
      [product()],
    );
    assert.equal(rows[0].safka_property_id, "red");
    assert.equal(rows[0].variant_label, "أحمر");
  });

  it("rejects an unavailable or unknown variant", () => {
    assert.throws(
      () => buildOrderLines([{ productId: "p1", qty: 1, variantId: "gone" }], [product()]),
      OrderValidationError,
    );
    assert.throws(
      () => buildOrderLines([{ productId: "p1", qty: 1, variantId: "nope" }], [product()]),
      OrderValidationError,
    );
  });

  it("caps quantity at variant stock and at product stock", () => {
    assert.throws(
      () => buildOrderLines([{ productId: "p1", qty: 2, variantId: "blue" }], [product()]),
      (e: unknown) => e instanceof OrderValidationError && /المتاح/.test(e.message),
    );
    assert.throws(
      () =>
        buildOrderLines(
          [
            { productId: "p1", qty: 3, variantId: "red" },
            { productId: "p1", qty: 2, variantId: "blue" },
          ],
          [product()],
        ),
      OrderValidationError,
    );
  });

  it("single variant stays automatic", () => {
    const { rows } = buildOrderLines(
      [{ productId: "p1", qty: 1 }],
      [product({ variants: [variants[0]] })],
    );
    assert.equal(rows[0].safka_property_id, "red");
    assert.equal(rows[0].variant_label, null);
  });

  it("schema accepts variantId and idempotencyKey, rejects a bad key", () => {
    const base = {
      customerName: "اختبار",
      phone: "01000000001",
      country: "EG",
      shippingGovernorate: "gov",
      address: "عنوان اختبار",
      items: [{ productId: "123e4567-e89b-12d3-a456-426614174000", qty: 1, variantId: "red" }],
      idempotencyKey: "123e4567-e89b-12d3-a456-426614174001",
    };
    assert.equal(orderRequestSchema.safeParse(base).success, true);
    assert.equal(
      orderRequestSchema.safeParse({ ...base, idempotencyKey: "not-a-uuid" }).success,
      false,
    );
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  chairOfferTotal,
  chairOfferSavings,
  chairOfferCommission,
  isChairOfferOrder,
  isValidChairOfferQty,
  parseChairOfferParam,
} from "../lib/orders/chair-offer.ts";
import { buildSafkaOrderPayload } from "../lib/safka/order-payload.ts";

describe("chair offer totals", () => {
  it("prices 1 / 2 / 3+ chairs with the bundle discount", () => {
    assert.equal(chairOfferTotal(1), 549);
    assert.equal(chairOfferTotal(2), 999);
    assert.equal(chairOfferTotal(3), 1299);
    assert.equal(chairOfferTotal(4), 1599);
    assert.equal(chairOfferTotal(10), 3399);
  });

  it("savings vs buying one by one", () => {
    assert.equal(chairOfferSavings(1), 0);
    assert.equal(chairOfferSavings(2), 99);
    assert.equal(chairOfferSavings(3), 348);
  });

  it("rejects invalid quantities", () => {
    assert.equal(isValidChairOfferQty(0), false);
    assert.equal(isValidChairOfferQty(11), false);
    assert.equal(isValidChairOfferQty(1.5), false);
    assert.throws(() => chairOfferTotal(0));
  });
});

describe("chair offer commission (total - cost x qty - shipping once)", () => {
  it("Cairo 85 shipping: 1 chair = 239, 2 chairs = 464, 3 = 539", () => {
    assert.equal(chairOfferCommission(549, 1, 225, 85), 239);
    assert.equal(chairOfferCommission(999, 2, 225, 85), 464);
    assert.equal(chairOfferCommission(1299, 3, 225, 85), 539);
  });

  it("far governorate 110 shipping comes out of commission, total fixed", () => {
    assert.equal(chairOfferCommission(999, 2, 225, 110), 439);
    assert.equal(chairOfferCommission(549, 1, 225, 110), 214);
  });

  it("recognises stored offer orders by total + qty, current and legacy price", () => {
    assert.equal(isChairOfferOrder(999, 2), true);
    assert.equal(isChairOfferOrder(549, 1), true);
    assert.equal(isChairOfferOrder(1299, 3), true);
    assert.equal(isChairOfferOrder(1013, 2), false);
    // Orders stored at earlier prices stay recognised.
    assert.equal(isChairOfferOrder(899, 2), true);
    assert.equal(isChairOfferOrder(499, 1), true);
    assert.equal(isChairOfferOrder(1699, 4), true);
    assert.equal(isChairOfferOrder(1449, 3), true);
  });
});

describe("Safka payload with commission override", () => {
  it("sends offer total and exact commission, qty as string", () => {
    const { payload } = buildSafkaOrderPayload({
      clientName: "محمد اختبار",
      phone: "01126691937",
      address: "القاهرة",
      cityId: null,
      shippingGovernorate: "gov-id",
      total: 999,
      note: "",
      commissionTotal: 464,
      lines: [
        { safkaProductId: "safka-chair", safkaPropertyId: "prop", quantity: 2, commission: 239 },
      ],
    });
    assert.equal(payload.total, 999);
    assert.equal(payload.commission, 464);
    assert.deepEqual(payload.items, [{ product: "safka-chair", property: "prop", qty: "2" }]);
  });
});

describe("parseChairOfferParam", () => {
  it("preselects offer 2 and 3 from ad links", () => {
    assert.equal(parseChairOfferParam("2"), 2);
    assert.equal(parseChairOfferParam("3"), 3);
    assert.equal(parseChairOfferParam(["2"]), 2);
  });
  it("defaults to 1 for missing or invalid values", () => {
    assert.equal(parseChairOfferParam(undefined), 1);
    assert.equal(parseChairOfferParam("1"), 1);
    assert.equal(parseChairOfferParam("99"), 1);
    assert.equal(parseChairOfferParam("abc"), 1);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  attributionFromSearchParams,
  attributionLabel,
  sanitizeAttribution,
  sanitizeReferrer,
} from "../lib/orders/attribution.ts";
import { orderRequestSchema } from "../lib/orders/schema.ts";

describe("order attribution", () => {
  it("parses the distinct ad UTM values from the landing link", () => {
    for (const content of ["gift_v5_499_a", "self_v6_499", "ugc_v7_499"]) {
      const params = new URLSearchParams(
        `utm_source=facebook&utm_medium=cpc&utm_campaign=chair_499&utm_content=${content}&fbclid=abc123`,
      );
      const attribution = attributionFromSearchParams(params, "/lp/chair");
      assert.equal(attribution?.utmContent, content);
      assert.equal(attribution?.fbclid, "abc123");
      assert.equal(attribution?.landingPath, "/lp/chair");
      assert.equal(attributionLabel(attribution), content);
    }
  });

  it("returns null when there is no attribution", () => {
    assert.deepEqual(attributionFromSearchParams(new URLSearchParams(""), "/"), {
      landingPath: "/",
    });
    assert.equal(sanitizeAttribution(null), null);
    assert.equal(sanitizeAttribution("gift"), null);
    assert.equal(sanitizeAttribution({}), null);
    assert.equal(attributionLabel(null), null);
  });

  it("bounds and cleans untrusted values", () => {
    const attribution = sanitizeAttribution({
      utmContent: `  gift\u0000_v5 ${"x".repeat(300)}`,
      fbclid: "y".repeat(900),
      landingPath: "https://evil.example/phish?x=1",
      referrer: "https://www.facebook.com/ads?token=secret",
    });
    assert.ok((attribution?.utmContent?.length ?? 999) <= 200);
    assert.ok(!attribution?.utmContent?.includes("\u0000"));
    assert.equal(attribution?.fbclid?.length, 512);
    assert.equal(attribution?.landingPath, undefined);
    assert.equal(attribution?.referrer, "https://www.facebook.com/ads");
  });

  it("rejects non-http referrers", () => {
    assert.equal(sanitizeReferrer("javascript:alert(1)"), undefined);
    assert.equal(sanitizeReferrer("not a url"), undefined);
  });

  it("never blocks an order: malformed attribution is dropped by the schema", () => {
    const base = {
      customerName: "عميل اختبار",
      phone: "01000000000",
      country: "EG",
      shippingGovernorate: "gov-id",
      address: "شارع الاختبار",
      items: [{ productId: "1789060a-89e4-4d87-8c89-32ba0412579a", qty: 2 }],
      offer: "chair" as const,
    };
    const withAttribution = orderRequestSchema.parse({
      ...base,
      attribution: { utmContent: "ugc_v7_499", fbclid: "abc" },
    });
    assert.equal(withAttribution.attribution?.utmContent, "ugc_v7_499");

    const malformed = orderRequestSchema.parse({
      ...base,
      attribution: "not-an-object",
    });
    assert.equal(malformed.attribution, undefined);

    const missing = orderRequestSchema.parse(base);
    assert.equal(missing.attribution, undefined);
  });
});

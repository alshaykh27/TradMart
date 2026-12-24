import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildChairAddress,
  missingChairAddressParts,
  optionalChairAddressHints,
  validateChairAddress,
} from "../lib/lp/chair-address.ts";

const minimal = {
  area: "مدينة نصر",
  street: "شارع مصطفى النحاس",
  building: "",
  landmark: "",
};

describe("validateChairAddress", () => {
  it("accepts the minimum: area + street only", () => {
    assert.deepEqual(validateChairAddress(minimal), {});
    assert.deepEqual(missingChairAddressParts(minimal), []);
  });

  it("rejects a missing area or street, field by field", () => {
    const errors = validateChairAddress({ ...minimal, area: "", street: "ش" });
    assert.deepEqual(Object.keys(errors).sort(), ["area", "street"]);
  });

  it("never blocks on optional building/landmark/floor", () => {
    assert.deepEqual(validateChairAddress({ ...minimal, floor: "" }), {});
    assert.deepEqual(optionalChairAddressHints(minimal), [
      "رقم العمارة أو المنزل",
      "أقرب علامة مميزة",
    ]);
    assert.deepEqual(
      optionalChairAddressHints({ ...minimal, building: "12", landmark: "بجوار مسجد النور" }),
      [],
    );
  });
});

describe("buildChairAddress", () => {
  it("joins filled parts into one organised line", () => {
    assert.equal(
      buildChairAddress(
        { ...minimal, building: "12", landmark: "بجوار مسجد النور", floor: "الدور الثالث، شقة 5" },
        "01012345678",
        "01112345678",
      ),
      "المركز/المدينة: مدينة نصر — الشارع: شارع مصطفى النحاس — عمارة/منزل: 12 — أقرب علامة مميزة: بجوار مسجد النور — الدور/الشقة: الدور الثالث، شقة 5 — رقم بديل للمتابعة: 01012345678",
    );
  });

  it("omits empty optional parts and a duplicate alternate phone", () => {
    const address = buildChairAddress(minimal, "01112345678", "01112345678");
    assert.equal(
      address,
      "المركز/المدينة: مدينة نصر — الشارع: شارع مصطفى النحاس",
    );
  });
});

"use client";

import { useEffect, useState } from "react";
import { chairOfferSavings, chairOfferTotal } from "@/lib/orders/chair-offer";

export const CHAIR_OFFER_EVENT = "chair-offer-select";

function fmt(value: number): string {
  return value.toLocaleString("ar-EG-u-nu-latn");
}

/** Offer cards that actually select the quantity in the form + sticky CTA. */
export default function ChairOfferCards({ initialQty }: { initialQty: number }) {
  const [qty, setQty] = useState(initialQty);

  useEffect(() => {
    const onSelect = (e: Event) => setQty((e as CustomEvent<number>).detail);
    window.addEventListener(CHAIR_OFFER_EVENT, onSelect);
    return () => window.removeEventListener(CHAIR_OFFER_EVENT, onSelect);
  }, []);

  function choose(q: number) {
    setQty(q);
    window.dispatchEvent(new CustomEvent(CHAIR_OFFER_EVENT, { detail: q }));
    document.getElementById("order")?.scrollIntoView({ behavior: "smooth" });
  }

  return (
    <div className="grid grid-cols-3 gap-2 text-center">
      {[
        { q: 1, label: "قطعة" },
        { q: 2, label: "قطعتان · الأوفر" },
        { q: 3, label: "3 للجامع · صدقة جارية" },
      ].map(({ q, label }) => (
        <button
          key={q}
          type="button"
          aria-pressed={qty === q}
          onClick={() => choose(q)}
          className={`rounded-2xl border-2 px-2 py-3 ${
            qty === q ? "border-brand bg-brand/5 shadow-soft" : "border-slate-100 bg-white"
          }`}
        >
          <span className="block text-xs font-extrabold text-emerald-700">{label}</span>
          <span className="block text-lg font-extrabold text-navy">{fmt(chairOfferTotal(q))}</span>
          <span className="block text-[11px] font-bold text-slate-500">
            {chairOfferSavings(q) > 0 ? `وفّر ${fmt(chairOfferSavings(q))}` : "شامل الشحن"}
          </span>
        </button>
      ))}
    </div>
  );
}

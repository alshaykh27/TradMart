"use client";

import { useEffect, useState } from "react";
import { chairOfferTotal } from "@/lib/orders/chair-offer";
import { CHAIR_OFFER_EVENT } from "@/components/lp/ChairOfferCards";

/**
 * Fixed order button for /lp/chair. Hides itself while the order form
 * section is on screen so it never covers the form fields, the error
 * message, or the submit button.
 */
export default function StickyOrderCta({ initialQty = 1 }: { initialQty?: number }) {
  const [formVisible, setFormVisible] = useState(false);
  const [qty, setQty] = useState(initialQty);
  const priceLabel = chairOfferTotal(qty).toLocaleString("ar-EG-u-nu-latn");

  useEffect(() => {
    const target = document.getElementById("order");
    const onSelectEarly = (e: Event) => setQty((e as CustomEvent<number>).detail);
    window.addEventListener(CHAIR_OFFER_EVENT, onSelectEarly);
    if (!target || typeof IntersectionObserver === "undefined") {
      return () => window.removeEventListener(CHAIR_OFFER_EVENT, onSelectEarly);
    }
    const observer = new IntersectionObserver(
      (entries) => setFormVisible(entries.some((e) => e.isIntersecting)),
      { rootMargin: "-10% 0px -10% 0px" },
    );
    observer.observe(target);
    return () => {
      observer.disconnect();
      window.removeEventListener(CHAIR_OFFER_EVENT, onSelectEarly);
    };
  }, []);

  if (formVisible) return null;

  return (
    <a
      href="#order"
      className="fixed inset-x-4 z-10 rounded-2xl bg-brand py-4 text-center text-lg font-extrabold text-white shadow-lg"
      style={{ bottom: "calc(1rem + env(safe-area-inset-bottom))" }}
    >
      اطلب الآن — {priceLabel} جنيه · الدفع عند الاستلام
    </a>
  );
}

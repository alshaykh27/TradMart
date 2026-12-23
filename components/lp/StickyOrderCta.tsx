"use client";

import { useEffect, useState } from "react";

/**
 * Fixed order button for /lp/chair. Hides itself while the order form
 * section is on screen so it never covers the form fields, the error
 * message, or the submit button.
 */
export default function StickyOrderCta({ priceLabel }: { priceLabel: string }) {
  const [formVisible, setFormVisible] = useState(false);

  useEffect(() => {
    const target = document.getElementById("order");
    if (!target || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => setFormVisible(entries.some((e) => e.isIntersecting)),
      { rootMargin: "-10% 0px -10% 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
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

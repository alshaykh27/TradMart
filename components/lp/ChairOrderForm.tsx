"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { trackMarketingEvent } from "@/lib/marketing/browser";

type GovernorateOption = { governorate_id: string; name_ar: string };

const EGYPT_PHONE = /^01[0125][0-9]{8}$/;

export default function ChairOrderForm({
  productId,
  price,
}: {
  productId: string;
  price: number;
}) {
  const [governorates, setGovernorates] = useState<GovernorateOption[]>([]);
  const [form, setForm] = useState({ name: "", phone: "", governorate: "", address: "", website: "" });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const checkoutTracked = useRef(false);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("governorate_pricing")
      .select("governorate_id, name_ar")
      .order("name_ar")
      .then(({ data, error: err }) => {
        if (!cancelled) setGovernorates(err ? [] : (data ?? []));
      });
    return () => { cancelled = true; };
  }, []);

  function update(field: keyof typeof form, value: string) {
    if (!checkoutTracked.current) {
      checkoutTracked.current = true;
      trackMarketingEvent("InitiateCheckout", { contentIds: [productId], value: price, numItems: 1 });
    }
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const phone = form.phone.replace(/[\s-]/g, "");
    if (!form.name.trim()) return setError("اكتب الاسم");
    if (!EGYPT_PHONE.test(phone)) return setError("اكتب رقم تليفون مصري صحيح يبدأ بـ01");
    if (!form.governorate) return setError("اختر المحافظة");
    if (!form.address.trim()) return setError("اكتب العنوان");
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: form.name.trim(),
          phone,
          country: "EG",
          cityId: null,
          shippingGovernorate: form.governorate,
          address: form.address.trim(),
          website: form.website,
          items: [{ productId, qty: 1 }],
        }),
      });
      const result = (await res.json()) as { ok?: boolean; id?: string; total?: number; eventId?: string; error?: string };
      if (!res.ok || !result.ok || !result.id) {
        setError(result.error ?? "حصل خطأ، حاول تاني");
        setSubmitting(false);
        return;
      }
      trackMarketingEvent("Purchase", {
        eventId: result.eventId ?? null,
        contentIds: [productId],
        value: typeof result.total === "number" ? result.total : price,
        numItems: 1,
      });
      setDone(true);
    } catch {
      setError("حصل خطأ في الاتصال، حاول تاني");
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="rounded-3xl bg-emerald-50 p-6 text-center">
        <p className="text-xl font-extrabold text-emerald-800">تم استلام طلبك بنجاح</p>
        <p className="mt-2 text-sm leading-6 text-emerald-700">
          هنكلمك للتأكيد خلال 24–48 ساعة، والتوصيل خلال 2–5 أيام عمل. الدفع عند الاستلام.
        </p>
      </div>
    );
  }

  const inputCls = "w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base outline-none focus:border-brand";
  return (
    <form onSubmit={submit} className="space-y-3">
      <input className={inputCls} placeholder="الاسم بالكامل" value={form.name} onChange={(e) => update("name", e.target.value)} autoComplete="name" />
      <input className={inputCls} placeholder="رقم التليفون (01xxxxxxxxx)" value={form.phone} onChange={(e) => update("phone", e.target.value)} inputMode="tel" autoComplete="tel" dir="ltr" style={{ textAlign: "right" }} />
      <select className={inputCls} value={form.governorate} onChange={(e) => update("governorate", e.target.value)}>
        <option value="">اختر المحافظة</option>
        {governorates.map((g) => (
          <option key={g.governorate_id} value={g.governorate_id}>{g.name_ar}</option>
        ))}
      </select>
      <input className={inputCls} placeholder="العنوان بالتفصيل" value={form.address} onChange={(e) => update("address", e.target.value)} autoComplete="street-address" />
      <input className="hidden" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))} aria-hidden="true" />
      {error ? <p className="text-sm font-bold text-red-600">{error}</p> : null}
      <button type="submit" disabled={submitting} className="w-full rounded-2xl bg-brand py-4 text-lg font-extrabold text-white disabled:opacity-60">
        {submitting ? "جاري تأكيد الطلب..." : "تأكيد الطلب — الدفع عند الاستلام"}
      </button>
    </form>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { trackMarketingEvent } from "@/lib/marketing/browser";

type GovernorateOption = { governorate_id: string; name_ar: string };

const EGYPT_PHONE = /^01[0125][0-9]{8}$/;

export default function ChairOrderForm({
  productId,
  price,
  bundlePrice,
}: {
  productId: string;
  price: number;
  /** Total for 2 chairs: 2 x base price + one shipping fee (fold counted once). */
  bundlePrice: number;
}) {
  const [governorates, setGovernorates] = useState<GovernorateOption[]>([]);
  const [form, setForm] = useState({ name: "", phone: "", governorate: "", address: "", website: "" });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [qty, setQty] = useState<1 | 2>(1);
  const totalPrice = qty === 2 ? bundlePrice : price;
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
      trackMarketingEvent("InitiateCheckout", { contentIds: [productId], value: totalPrice, numItems: qty });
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
          cityId: "",
          shippingGovernorate: form.governorate,
          address: form.address.trim(),
          website: form.website,
          items: [{ productId, qty }],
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
        value: typeof result.total === "number" ? result.total : totalPrice,
        numItems: qty,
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
  const labelCls = "mb-1 block text-sm font-extrabold text-navy";
  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <span className={labelCls}>اختر العرض</span>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setQty(1)}
            className={`rounded-xl border px-3 py-3 text-base font-extrabold ${qty === 1 ? "border-brand bg-brand/5 text-navy" : "border-slate-300 bg-white text-slate-600"}`}
          >
            كرسي واحد
            <span className="block text-sm font-bold">{price.toLocaleString("ar-EG")} جنيه</span>
          </button>
          <button
            type="button"
            onClick={() => setQty(2)}
            className={`rounded-xl border px-3 py-3 text-base font-extrabold ${qty === 2 ? "border-brand bg-brand/5 text-navy" : "border-slate-300 bg-white text-slate-600"}`}
          >
            كرسيين
            <span className="block text-sm font-bold">{bundlePrice.toLocaleString("ar-EG")} جنيه</span>
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-500">الشحن مجاني في العرضين، والدفع عند الاستلام بعد المعاينة.</p>
      </div>
      <div>
        <label className={labelCls} htmlFor="lp-name">الاسم بالكامل</label>
        <input id="lp-name" className={inputCls} placeholder="اكتب اسمك" value={form.name} onChange={(e) => update("name", e.target.value)} autoComplete="name" />
      </div>
      <div>
        <label className={labelCls} htmlFor="lp-phone">رقم التليفون</label>
        <input id="lp-phone" className={inputCls} placeholder="01xxxxxxxxx" value={form.phone} onChange={(e) => update("phone", e.target.value)} inputMode="tel" autoComplete="tel" dir="ltr" style={{ textAlign: "right" }} />
        <p className="mt-1 text-xs text-slate-500">هنكلمك على الرقم ده لتأكيد الطلب.</p>
      </div>
      <div>
        <label className={labelCls} htmlFor="lp-governorate">المحافظة</label>
        <select id="lp-governorate" className={inputCls} value={form.governorate} onChange={(e) => update("governorate", e.target.value)}>
          <option value="">اختر المحافظة</option>
          {governorates.map((g) => (
            <option key={g.governorate_id} value={g.governorate_id}>{g.name_ar}</option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="lp-address">العنوان بالتفصيل</label>
        <input id="lp-address" className={inputCls} placeholder="الشارع والمنطقة وعلامة مميزة" value={form.address} onChange={(e) => update("address", e.target.value)} autoComplete="street-address" />
      </div>
      <input className="hidden" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))} aria-hidden="true" />
      {error ? <p className="text-sm font-bold text-red-600">{error}</p> : null}
      <button type="submit" disabled={submitting} className="w-full rounded-2xl bg-brand py-4 text-lg font-extrabold text-white disabled:opacity-60">
        {submitting ? "جاري تأكيد الطلب..." : "تأكيد الطلب — الدفع عند الاستلام"}
      </button>
      <p className="text-center text-sm font-bold text-slate-600">
        معاينة قبل الدفع — تدفع بس لما تستلم وتشوف المنتج.
      </p>
    </form>
  );
}

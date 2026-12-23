"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { trackMarketingEvent } from "@/lib/marketing/browser";
import {
  CHAIR_EXTRA_UNIT,
  CHAIR_OFFER_MAX_QTY,
  chairOfferSavings,
  chairOfferTotal,
} from "@/lib/orders/chair-offer";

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
  const [qty, setQty] = useState(1);
  const offerTotal = qty === 1 ? price : chairOfferTotal(qty);
  const savings = chairOfferSavings(qty);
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
      trackMarketingEvent("InitiateCheckout", { contentIds: [productId], value: offerTotal, numItems: qty });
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
          offer: "chair",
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
        value: typeof result.total === "number" ? result.total : offerTotal,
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
        <span className={labelCls}>اختار العرض — الشحن مجاني والدفع عند الاستلام</span>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="اختار العرض">
          {[
            { q: 1, label: "كرسي واحد" },
            { q: 2, label: "كرسيين" },
            { q: 3, label: "3 كراسي" },
          ].map(({ q, label }) => {
            const selected = qty === q;
            const save = chairOfferSavings(q);
            return (
              <button
                key={q}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setQty(q)}
                className={`rounded-2xl border-2 px-2 py-3 text-center transition ${
                  selected
                    ? "border-brand bg-brand/5 shadow-soft"
                    : "border-slate-200 bg-white"
                }`}
              >
                <span className="block text-sm font-extrabold text-navy">{label}</span>
                <span className="mt-1 block text-lg font-extrabold text-brand">
                  {chairOfferTotal(q).toLocaleString("ar-EG")} جنيه
                </span>
                {save > 0 ? (
                  <span className="mt-1 inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                    وفّر {save.toLocaleString("ar-EG")} جنيه
                  </span>
                ) : (
                  <span className="mt-1 inline-block px-2 py-0.5 text-[11px] font-bold text-slate-400">
                    شامل الشحن
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3">
          <span className="text-sm font-extrabold text-navy">
            عايز أكتر؟ كل كرسي إضافي بـ{CHAIR_EXTRA_UNIT.toLocaleString("ar-EG")} جنيه
          </span>
          <span className="flex items-center gap-3">
            <button
              type="button"
              aria-label="قلل الكمية"
              disabled={qty <= 1}
              onClick={() => setQty((v) => Math.max(1, v - 1))}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 text-lg font-extrabold text-navy disabled:opacity-40"
            >
              −
            </button>
            <span className="min-w-6 text-center text-lg font-extrabold text-navy">{qty}</span>
            <button
              type="button"
              aria-label="زود الكمية"
              disabled={qty >= CHAIR_OFFER_MAX_QTY}
              onClick={() => setQty((v) => Math.min(CHAIR_OFFER_MAX_QTY, v + 1))}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-lg font-extrabold text-white disabled:opacity-40"
            >
              +
            </button>
          </span>
        </div>
        <p className="mt-2 text-center text-base font-extrabold text-navy">
          الإجمالي: {offerTotal.toLocaleString("ar-EG")} جنيه شامل الشحن
          {savings > 0 ? (
            <span className="text-emerald-700"> — وفّرت {savings.toLocaleString("ar-EG")} جنيه</span>
          ) : null}
        </p>
        <p className="mt-1 text-center text-xs text-slate-500">
          طلب واحد وبيانات مرة واحدة مهما زودت الكمية.
        </p>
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
        {submitting
          ? "جاري تأكيد الطلب..."
          : `تأكيد الطلب — ${offerTotal.toLocaleString("ar-EG")} جنيه عند الاستلام`}
      </button>
      <p className="text-center text-sm font-bold text-slate-600">
        معاينة قبل الدفع — تدفع بس لما تستلم وتشوف المنتج.
      </p>
    </form>
  );
}

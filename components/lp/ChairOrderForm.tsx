"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { trackMarketingEvent } from "@/lib/marketing/browser";
import {
  CHAIR_EXTRA_UNIT,
  CHAIR_OFFER_MAX_QTY,
  chairOfferSavings,
  chairOfferTotal,
} from "@/lib/orders/chair-offer";
import { CHAIR_OFFER_EVENT } from "@/components/lp/ChairOfferCards";
import { safeCustomerError } from "@/lib/orders/customer-message";
import { readStoredAttribution } from "@/lib/orders/attribution";
import {
  buildChairAddress,
  missingChairAddressParts,
  optionalChairAddressHints,
  validateChairAddress,
  CHAIR_ADDRESS_LABELS,
  type ChairAddressField,
} from "@/lib/lp/chair-address";

type GovernorateOption = { governorate_id: string; name_ar: string };
type FieldName = "name" | "phone" | "altPhone" | "governorate" | ChairAddressField;
type FieldErrors = Partial<Record<FieldName, string>>;

const EGYPT_PHONE = /^01[0125][0-9]{8}$/;

/**
 * Accept the ways people actually type an Egyptian mobile: Arabic-Indic
 * digits (٠١٠…), spaces/dashes, and +20 / 0020 / 20 prefixes. Returns the
 * local 01xxxxxxxxx form the order API expects.
 */
function normalizePhone(raw: string): string {
  let digits = raw
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[\s\-()]/g, "");
  if (digits.startsWith("+20")) digits = `0${digits.slice(3)}`;
  else if (digits.startsWith("0020")) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith("20") && digits.length === 12) digits = `0${digits.slice(2)}`;
  return digits;
}

/** Latin digits, matching the prices as written in the ad. */
function fmt(value: number): string {
  return value.toLocaleString("ar-EG-u-nu-latn");
}

export default function ChairOrderForm({
  productId,
  price,
  initialQty = 1,
}: {
  productId: string;
  price: number;
  initialQty?: number;
}) {
  const [governorates, setGovernorates] = useState<GovernorateOption[]>([]);
  const [govState, setGovState] = useState<"loading" | "ready" | "error">("loading");
  const [form, setForm] = useState({ name: "", phone: "", altPhone: "", governorate: "", area: "", street: "", building: "", landmark: "", floor: "", website: "" });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [qty, setQtyState] = useState(initialQty);
  const setQty = (q: number | ((v: number) => number)) => {
    setQtyState((prev) => {
      const next = typeof q === "function" ? (q as (v: number) => number)(prev) : q;
      window.dispatchEvent(new CustomEvent(CHAIR_OFFER_EVENT, { detail: next }));
      return next;
    });
  };
  const offerTotal = qty === 1 ? price : chairOfferTotal(qty);
  const savings = chairOfferSavings(qty);
  const checkoutTracked = useRef(false);
  // One key per checkout attempt; retries replay the same order server-side.
  const idempotencyKey = useRef<string>(crypto.randomUUID());

  const loadGovernorates = useCallback(() => {
    setGovState("loading");
    createClient()
      .from("governorate_pricing")
      .select("governorate_id, name_ar")
      .order("name_ar")
      .then(({ data, error: err }) => {
        if (err || !data || data.length === 0) {
          setGovernorates([]);
          setGovState("error");
        } else {
          setGovernorates(data);
          setGovState("ready");
        }
      });
  }, []);

  useEffect(() => {
    loadGovernorates();
  }, [loadGovernorates]);

  useEffect(() => {
    const onSelect = (e: Event) => setQtyState((e as CustomEvent<number>).detail);
    window.addEventListener(CHAIR_OFFER_EVENT, onSelect);
    return () => window.removeEventListener(CHAIR_OFFER_EVENT, onSelect);
  }, []);

  function update(field: keyof typeof form, value: string) {
    if (!checkoutTracked.current) {
      checkoutTracked.current = true;
      trackMarketingEvent("InitiateCheckout", { contentIds: [productId], value: offerTotal, numItems: qty });
    }
    setForm((f) => ({ ...f, [field]: value }));
    setFieldErrors((errs) => ({ ...errs, [field]: undefined }));
  }

  function validate(): { errors: FieldErrors; phone: string } {
    const phone = normalizePhone(form.phone);
    const errors: FieldErrors = {};
    if (form.name.trim().length < 3) errors.name = "اكتب اسمك بالكامل";
    if (!EGYPT_PHONE.test(phone)) {
      errors.phone = "اكتب رقم موبايل مصري صحيح من 11 رقم يبدأ بـ01 (مثال: 01xxxxxxxxx)";
    }
    if (form.altPhone.trim() && !EGYPT_PHONE.test(normalizePhone(form.altPhone))) {
      errors.altPhone = "اكتب الرقم البديل صحيح من 11 رقم يبدأ بـ01، أو سيبه فاضي";
    }
    if (!form.governorate) errors.governorate = "اختر المحافظة علشان نوصلّك";
    Object.assign(errors, validateChairAddress(form));
    return { errors, phone };
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const { errors, phone } = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError("راجع الخانات اللي تحتها كلام أحمر وكملها، وبعدين أكّد الطلب.");
      const first = (["name", "phone", "altPhone", "governorate", "area", "street"] as FieldName[]).find((f) => errors[f]);
      if (first) {
        document.getElementById(`lp-${first}`)?.focus({ preventScroll: false });
      }
      return;
    }
    setFieldErrors({});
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
          address: buildChairAddress(
            form,
            form.altPhone.trim() ? normalizePhone(form.altPhone) : undefined,
            phone,
          ),
          website: form.website,
          offer: "chair",
          idempotencyKey: idempotencyKey.current,
          attribution: readStoredAttribution(),
          items: [{ productId, qty }],
        }),
      });
      const result = (await res.json()) as { ok?: boolean; id?: string; total?: number; eventId?: string; error?: string };
      if (!res.ok || !result.ok || !result.id) {
        setError(safeCustomerError(result.error));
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
      setError(safeCustomerError(null));
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="rounded-3xl bg-emerald-50 p-6 text-center">
        <p className="text-xl font-extrabold text-emerald-800">تم استلام طلبك بنجاح</p>
        <p className="mt-2 text-sm leading-6 text-emerald-700">
          هنتابع معاك خلال 24–48 ساعة عن طريق واتساب أو مكالمة تليفونية لتأكيد الطلب.
          التوصيل خلال 2–5 أيام عمل بعد التأكيد، والدفع عند الاستلام.
        </p>
      </div>
    );
  }

  const inputCls = (field: FieldName) =>
    `w-full rounded-xl border bg-white px-4 py-3 text-base outline-none focus:border-brand ${
      fieldErrors[field] ? "border-red-500" : "border-slate-300"
    }`;
  const labelCls = "mb-1 block text-sm font-extrabold text-navy";
  const fieldError = (field: FieldName) =>
    fieldErrors[field] ? (
      <p id={`lp-${field}-error`} role="alert" className="mt-1 text-sm font-bold text-red-600">
        {fieldErrors[field]}
      </p>
    ) : null;

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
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
                {q === 2 ? (
                  <span className="mb-1 inline-block rounded-full bg-brand px-2 py-0.5 text-[11px] font-bold text-white">
                    الأوفر
                  </span>
                ) : null}
                <span className="block text-sm font-extrabold text-navy">{label}</span>
                <span className="mt-1 block text-lg font-extrabold text-brand">
                  {fmt(chairOfferTotal(q))} جنيه
                </span>
                {save > 0 ? (
                  <span className="mt-1 inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                    وفّر {fmt(save)} جنيه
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
            عايز أكتر؟ كل كرسي إضافي بـ{fmt(CHAIR_EXTRA_UNIT)} جنيه
          </span>
          <span className="flex items-center gap-3">
            <button
              type="button"
              aria-label="قلل الكمية"
              disabled={qty <= 1}
              onClick={() => setQty((v) => Math.max(1, v - 1))}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-300 text-lg font-extrabold text-navy disabled:opacity-40"
            >
              −
            </button>
            <span className="min-w-6 text-center text-lg font-extrabold text-navy">{qty}</span>
            <button
              type="button"
              aria-label="زود الكمية"
              disabled={qty >= CHAIR_OFFER_MAX_QTY}
              onClick={() => setQty((v) => Math.min(CHAIR_OFFER_MAX_QTY, v + 1))}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-brand text-lg font-extrabold text-white disabled:opacity-40"
            >
              +
            </button>
          </span>
        </div>
        <p className="mt-2 text-center text-base font-extrabold text-navy">
          الإجمالي: {fmt(offerTotal)} جنيه شامل الشحن
          {savings > 0 ? (
            <span className="text-emerald-700"> — وفّرت {fmt(savings)} جنيه</span>
          ) : null}
        </p>
        <p className="mt-1 text-center text-xs text-slate-500">
          طلب واحد وبيانات مرة واحدة مهما زودت الكمية.
        </p>
      </div>
      <p className="rounded-2xl border-2 border-amber-200 bg-amber-50 px-4 py-3 text-sm font-extrabold leading-6 text-amber-900">
        بعد ما تطلب، هنتابع معاك خلال 24–48 ساعة عن طريق واتساب أو مكالمة تليفونية لتأكيد الطلب.
        اكتب رقم واتساب أو تليفون صحيح عشان نقدر نوصلّك بسهولة.
      </p>
      <div>
        <label className={labelCls} htmlFor="lp-name">الاسم بالكامل</label>
        <input
          id="lp-name"
          className={inputCls("name")}
          placeholder="اكتب اسمك"
          value={form.name}
          onChange={(e) => update("name", e.target.value)}
          autoComplete="name"
          aria-invalid={Boolean(fieldErrors.name)}
          aria-describedby={fieldErrors.name ? "lp-name-error" : undefined}
        />
        {fieldError("name")}
      </div>
      <div>
        <label className={labelCls} htmlFor="lp-phone">رقم واتساب أو تليفون</label>
        <input
          id="lp-phone"
          className={inputCls("phone")}
          placeholder="01xxxxxxxxx"
          value={form.phone}
          onChange={(e) => update("phone", e.target.value)}
          inputMode="tel"
          autoComplete="tel"
          dir="ltr"
          style={{ textAlign: "right" }}
          aria-invalid={Boolean(fieldErrors.phone)}
          aria-describedby={fieldErrors.phone ? "lp-phone-error" : undefined}
        />
        {fieldError("phone") ?? (
          <p className="mt-1 text-xs font-bold text-slate-600">هنتابع معاك على الرقم ده عن طريق واتساب أو مكالمة تليفونية لتأكيد الطلب.</p>
        )}
      </div>
      <div>
        <label className={labelCls} htmlFor="lp-governorate">المحافظة</label>
        <select
          id="lp-governorate"
          className={inputCls("governorate")}
          value={form.governorate}
          onChange={(e) => update("governorate", e.target.value)}
          disabled={govState !== "ready"}
          aria-invalid={Boolean(fieldErrors.governorate)}
          aria-describedby={fieldErrors.governorate ? "lp-governorate-error" : undefined}
        >
          <option value="">
            {govState === "loading" ? "جاري تحميل المحافظات..." : "اختر المحافظة"}
          </option>
          {governorates.map((g) => (
            <option key={g.governorate_id} value={g.governorate_id}>{g.name_ar}</option>
          ))}
        </select>
        {govState === "error" ? (
          <p role="alert" className="mt-1 text-sm font-bold text-red-600">
            المحافظات ما اتحملتش، ممكن يكون النت ضعيف.{" "}
            <button type="button" onClick={loadGovernorates} className="underline">
              حاول تاني
            </button>
          </p>
        ) : (
          fieldError("governorate")
        )}
      </div>
      <div>
        <label className={labelCls} htmlFor="lp-area">المركز / المدينة</label>
          <input
            id="lp-area"
            className={inputCls("area")}
            placeholder="مثال: مدينة نصر أو مركز ..."
            value={form.area}
            onChange={(e) => update("area", e.target.value)}
            autoComplete="address-level2"
            aria-invalid={Boolean(fieldErrors.area)}
            aria-describedby={fieldErrors.area ? "lp-area-error" : undefined}
          />
        {fieldError("area")}
      </div>
      <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
        <p className="text-sm font-extrabold text-navy">العنوان الأساسي بس يكفي — المحافظة والمركز والشارع</p>
        <p className="mt-1 text-xs leading-5 text-slate-600">
          مثال لعنوان مكتمل: مدينة نصر — شارع مصطفى النحاس — عمارة 12 — بجوار مسجد النور.
        </p>
        <div className="mt-3 space-y-3">
          <div>
            <label className={labelCls} htmlFor="lp-street">الشارع أو وصف واضح للمكان</label>
            <input
              id="lp-street"
              className={inputCls("street")}
              placeholder="مثال: شارع مصطفى النحاس"
              value={form.street}
              onChange={(e) => update("street", e.target.value)}
              autoComplete="street-address"
              aria-invalid={Boolean(fieldErrors.street)}
              aria-describedby={fieldErrors.street ? "lp-street-error" : undefined}
            />
            {fieldError("street")}
          </div>
          <details className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <summary className="cursor-pointer text-sm font-extrabold text-navy">إضافة تفاصيل اختيارية (عمارة / دور / علامة / رقم بديل)</summary>
            <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls} htmlFor="lp-building">رقم العمارة أو المنزل (اختياري)</label>
              <input
                id="lp-building"
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base outline-none focus:border-brand"
                placeholder="مثال: 12"
                value={form.building}
                onChange={(e) => update("building", e.target.value)}
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="lp-floor">الدور / الشقة (اختياري)</label>
              <input
                id="lp-floor"
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base outline-none focus:border-brand"
                placeholder="مثال: الدور الثالث، شقة 5"
                value={form.floor}
                onChange={(e) => update("floor", e.target.value)}
              />
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="lp-landmark">أقرب علامة مميزة (اختياري)</label>
            <input
              id="lp-landmark"
              className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base outline-none focus:border-brand"
              placeholder="مثال: بجوار مسجد النور أو جنب صيدلية معروفة"
              value={form.landmark}
              onChange={(e) => update("landmark", e.target.value)}
            />
            <p className="mt-1 text-xs text-slate-500">لو كتبتها، مندوب الشحن هيوصل لعنوانك أسرع.</p>
          </div>
      <div>
        <label className={labelCls} htmlFor="lp-altPhone">رقم بديل (اختياري)</label>
        <input
          id="lp-altPhone"
          className={inputCls("altPhone")}
          placeholder="01xxxxxxxxx"
          value={form.altPhone}
          onChange={(e) => update("altPhone", e.target.value)}
          inputMode="tel"
          autoComplete="tel"
          dir="ltr"
          style={{ textAlign: "right" }}
          aria-invalid={Boolean(fieldErrors.altPhone)}
          aria-describedby={fieldErrors.altPhone ? "lp-altPhone-error" : undefined}
        />
        {fieldError("altPhone") ?? (
          <p className="mt-1 text-xs text-slate-500">لو رقمك الأساسي مش متاح دايمًا، اكتب رقم تاني نقدر نوصلك عليه للتأكيد.</p>
        )}
      </div>
            </div>
          </details>
        </div>
        {(() => {
          const missing = missingChairAddressParts(form);
          const hints = optionalChairAddressHints(form);
          if (missing.length > 0) {
            return (
              <p className="mt-3 text-sm font-bold text-slate-600">
                لسه ناقص: {missing.map((f) => CHAIR_ADDRESS_LABELS[f]).join("، ")}
              </p>
            );
          }
          return hints.length === 0 ? (
            <p className="mt-3 text-sm font-extrabold text-emerald-700">✓ عنوانك مكتمل، كده التوصيل هيكون أسهل.</p>
          ) : (
            <p className="mt-3 text-sm font-bold text-slate-600">
              عنوانك جاهز للإرسال. ولو حابب التوصيل يكون أسرع، ممكن تضيف: {hints.join("، ")} (اختياري).
            </p>
          );
        })()}
      </div>
      <input className="hidden" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))} aria-hidden="true" />
      {error ? (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-bold text-red-700">
          {error}
        </p>
      ) : null}
      <button type="submit" disabled={submitting} className="w-full rounded-2xl bg-brand py-4 text-lg font-extrabold text-white disabled:opacity-60">
        {submitting
          ? "جاري إرسال الطلب…"
          : `تأكيد الطلب — ${fmt(offerTotal)} جنيه عند الاستلام`}
      </button>
      <p className="text-center text-sm font-bold text-slate-600">
        الدفع عند الاستلام — مفيش أي دفع مقدمًا.
      </p>
    </form>
  );
}

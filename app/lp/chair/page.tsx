import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import TrackViewContent from "@/components/marketing/TrackViewContent";
import ChairOrderForm from "@/components/lp/ChairOrderForm";
import StickyOrderCta from "@/components/lp/StickyOrderCta";
import { createPublicClient } from "@/lib/supabase/public";
import { shippingFoldApplied, storefrontPrice } from "@/lib/products/pricing";
import { withFoldFallback } from "@/lib/products/fold-columns";
import { chairOfferSavings, chairOfferTotal } from "@/lib/orders/chair-offer";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "كرسي الصلاة الشرعي",
  description: "كرسي صلاة بمقعد مبطن وقاعدة معدنية ثابتة، شحن مجاني والدفع عند الاستلام.",
  robots: { index: false, follow: false },
};

const PRODUCT_ID = "1789060a-89e4-4d87-8c89-32ba0412579a";

const FEATURES = [
  "مقعد مبطن بسمك 3 سم",
  "قاعدة معدنية ثابتة بأنابيب منحنية",
  "يتحمل حتى 150 كجم",
  "خفيف وسهل تنقله لأي مكان",
];

/** Latin digits, matching the price as written in the ad (549, not ٥٤٩). */
function fmt(value: number): string {
  return value.toLocaleString("ar-EG-u-nu-latn", { maximumFractionDigits: 2 });
}

export default async function ChairLandingPage() {
  const client = createPublicClient();
  const { data: product, error } = await withFoldFallback(
    () =>
      client
        .from("products")
        .select("id, name, price, image_url, stock, is_published, images, shipping_included, shipping_fold")
        .eq("id", PRODUCT_ID)
        .eq("is_published", true)
        .maybeSingle(),
    () =>
      client
        .from("products")
        .select("id, name, price, image_url, stock, is_published, images")
        .eq("id", PRODUCT_ID)
        .eq("is_published", true)
        .maybeSingle(),
  );
  if (error || !product) notFound();

  const basePrice = Number(product.price);
  const folded = shippingFoldApplied(product.shipping_included, product.shipping_fold);
  const displayPrice = storefrontPrice(basePrice, product.shipping_included, product.shipping_fold);
  const formattedPrice = fmt(displayPrice);

  const images = Array.isArray(product.images)
    ? (product.images as unknown as string[]).filter(
        (url): url is string => typeof url === "string" && /^https?:\/\/.+/.test(url),
      )
    : [];
  if (images.length === 0 && product.image_url) images.push(product.image_url);

  return (
    <main className="mx-auto w-full max-w-xl px-4 pb-28 pt-4">
      <TrackViewContent productId={product.id} productName={product.name} price={displayPrice} />

      {images[0] ? (
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-3xl bg-white sm:aspect-square">
          <Image src={images[0]} alt={product.name} fill priority sizes="(max-width: 640px) 100vw, 576px" className="object-cover" />
        </div>
      ) : null}

      <h1 className="mt-4 text-2xl font-extrabold text-navy">{product.name}</h1>
      <p className="mt-2 text-base leading-7 text-slate-600">
        كرسي صلاة بمقعد مبطن وقاعدة معدنية ثابتة، عملي وخفيف وسهل تنقله لأي مكان في البيت أو المسجد.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <p className="text-3xl font-extrabold text-brand">
          {formattedPrice} <span className="text-sm font-medium text-slate-500">جنيه</span>
        </p>
        {folded > 0 ? (
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">شحن مجاني</span>
        ) : null}
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">الدفع عند الاستلام</span>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">معاينة قبل الدفع</span>
      </div>

      <a
        href="#order"
        className="mt-3 block rounded-2xl border-2 border-emerald-100 bg-emerald-50 px-4 py-3 text-center text-sm font-extrabold leading-6 text-emerald-800"
      >
        عرض الكمية: كرسيين بـ{fmt(chairOfferTotal(2))} جنيه (وفّر {fmt(chairOfferSavings(2))}) ·
        3 كراسي بـ{fmt(chairOfferTotal(3))} جنيه (وفّر {fmt(chairOfferSavings(3))}) — الشحن مجاني
      </a>

      <p className="mt-3 text-sm font-bold leading-6 text-slate-600">
        معاينة قبل الدفع — لو المنتج مش زي الصورة ما تدفعش. الدفع عند الاستلام{folded > 0 ? " والشحن مجاني" : ""}.
        تأكيد الطلب خلال 24–48 ساعة، والتوصيل خلال 2–5 أيام عمل.
      </p>

      <a href="#order" className="mt-4 block rounded-2xl bg-brand py-4 text-center text-lg font-extrabold text-white">
        اطلب الآن — الدفع عند الاستلام
      </a>

      <ul className="mt-6 space-y-2">
        {FEATURES.map((f) => (
          <li key={f} className="flex items-center gap-2 rounded-xl bg-white px-4 py-3 font-bold text-navy">
            <span className="text-emerald-600">✓</span> {f}
          </li>
        ))}
      </ul>

      <section className="mt-8">
        <h2 className="mb-3 text-xl font-extrabold text-navy">شوف الكرسي في الفيديو</h2>
        <video
          className="mx-auto aspect-[9/16] w-full max-w-sm rounded-3xl bg-black object-cover"
          controls
          playsInline
          preload="none"
          poster={images[0]}
          src="/lp/chair/video"
        />
      </section>

      {images.slice(1, 4).map((src) => (
        <div key={src} className="relative mt-4 aspect-square w-full overflow-hidden rounded-3xl bg-white">
          <Image src={src} alt={product.name} fill loading="lazy" sizes="(max-width: 640px) 100vw, 576px" className="object-cover" />
        </div>
      ))}

      <section className="mt-8 rounded-3xl bg-white p-5">
        <h2 className="mb-3 text-xl font-extrabold text-navy">الطلب بيتم إزاي؟</h2>
        <ol className="space-y-2 text-sm font-bold leading-6 text-slate-600">
          <li>1. املأ بياناتك تحت واختار العرض.</li>
          <li>2. هنكلمك خلال 24–48 ساعة لتأكيد الطلب.</li>
          <li>3. التوصيل خلال 2–5 أيام عمل، تعاين المنتج وتدفع عند الاستلام.</li>
        </ol>
      </section>

      <section className="mt-4 rounded-3xl bg-white p-5">
        <h2 className="mb-3 text-xl font-extrabold text-navy">أسئلة سريعة</h2>
        <div className="space-y-3 text-sm leading-6 text-slate-600">
          <p><strong className="text-navy">الشحن بكام؟</strong> الشحن مجاني، والسعر اللي شايفه هو اللي هتدفعه.</p>
          <p><strong className="text-navy">أدفع إمتى؟</strong> عند الاستلام بس، وبعد ما تعاين المنتج.</p>
          <p><strong className="text-navy">ينفع هدية لوالدي أو والدتي؟</strong> أيوه، عملي وخفيف وسهل يتنقل في البيت أو المسجد.</p>
          <p><strong className="text-navy">أقدر أطلب أكتر من كرسي؟</strong> أيوه، اختار العرض في الفورم وبياناتك بتتدخل مرة واحدة.</p>
          <p><strong className="text-navy">هتكلموني من رقم غريب؟</strong> هنكلمك خلال 24–48 ساعة لتأكيد الطلب قبل الشحن، ومفيش أي دفع مقدمًا.</p>
          <p><strong className="text-navy">ينفع يتوصل لوالدي مباشرة؟</strong> أيوه، اكتب عنوانه ورقمه في الفورم والدفع عند الاستلام بعد المعاينة.</p>
        </div>
      </section>

      <section id="order" className="mt-8 scroll-mt-4 rounded-3xl bg-white p-5 shadow-soft">
        <h2 className="mb-1 text-xl font-extrabold text-navy">اطلب دلوقتي</h2>
        <p className="mb-4 text-sm text-slate-500">
          {formattedPrice} جنيه{folded > 0 ? " شامل الشحن" : ""} — معاينة قبل الدفع، والدفع عند الاستلام. تأكيد الطلب خلال 24–48 ساعة، والتوصيل خلال 2–5 أيام عمل.
        </p>
        <p className="mb-4 rounded-2xl border-2 border-emerald-100 bg-emerald-50 px-4 py-3 text-center text-sm font-extrabold leading-6 text-emerald-800">
          قطعتين {fmt(chairOfferTotal(2))} بدل {fmt(displayPrice * 2)} — واحدة لوالدك وواحدة لوالدتك، والشحن مجاني
        </p>
        <ChairOrderForm productId={product.id} price={displayPrice} />
      </section>

      <StickyOrderCta priceLabel={formattedPrice} />
    </main>
  );
}

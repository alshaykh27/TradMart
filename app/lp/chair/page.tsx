import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import TrackViewContent from "@/components/marketing/TrackViewContent";
import ChairOrderForm from "@/components/lp/ChairOrderForm";
import { createPublicClient } from "@/lib/supabase/public";
import { shippingFoldApplied, storefrontPrice } from "@/lib/products/pricing";
import { withFoldFallback } from "@/lib/products/fold-columns";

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
  const formattedPrice = displayPrice.toLocaleString("ar-EG", { maximumFractionDigits: 2 });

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
        <div className="relative aspect-square w-full overflow-hidden rounded-3xl bg-white">
          <Image src={images[0]} alt={product.name} fill priority sizes="(max-width: 640px) 100vw, 576px" className="object-cover" />
        </div>
      ) : null}

      <h1 className="mt-5 text-2xl font-extrabold text-navy">{product.name}</h1>
      <p className="mt-2 text-base leading-7 text-slate-600">
        كرسي صلاة بمقعد مبطن وقاعدة معدنية ثابتة، عملي وخفيف وسهل تنقله لأي مكان في البيت أو المسجد.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p className="text-3xl font-extrabold text-brand">
          {formattedPrice} <span className="text-sm font-medium text-slate-500">جنيه</span>
        </p>
        {folded > 0 ? (
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">شحن مجاني</span>
        ) : null}
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">الدفع عند الاستلام</span>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">معاينة قبل الدفع</span>
      </div>
      <p className="mt-3 text-sm font-bold leading-6 text-slate-600">
        تقدر تعاين المنتج قبل ما تدفع — الدفع عند الاستلام{folded > 0 ? " والشحن مجاني" : ""}.
      </p>

      <a href="#order" className="mt-5 block rounded-2xl bg-brand py-4 text-center text-lg font-extrabold text-white">
        اطلب الآن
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

      <section id="order" className="mt-8 scroll-mt-4 rounded-3xl bg-white p-5 shadow-soft">
        <h2 className="mb-1 text-xl font-extrabold text-navy">اطلب دلوقتي</h2>
        <p className="mb-4 text-sm text-slate-500">
          {formattedPrice} جنيه{folded > 0 ? " شامل الشحن" : ""} — معاينة قبل الدفع، والدفع عند الاستلام. تأكيد الطلب خلال 24–48 ساعة، والتوصيل خلال 2–5 أيام عمل.
        </p>
        <ChairOrderForm
          productId={product.id}
          price={displayPrice}
          bundlePrice={Math.round((displayPrice * 2 - folded) * 100) / 100}
        />
      </section>

      <a href="#order" className="fixed inset-x-4 bottom-4 z-10 rounded-2xl bg-brand py-4 text-center text-lg font-extrabold text-white shadow-lg">
        اطلب الآن — {formattedPrice} جنيه
      </a>
    </main>
  );
}

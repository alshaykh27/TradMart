import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import TrackViewContent from "@/components/marketing/TrackViewContent";
import ChairOrderForm from "@/components/lp/ChairOrderForm";
import StickyOrderCta from "@/components/lp/StickyOrderCta";
import ChairOfferCards from "@/components/lp/ChairOfferCards";
import Link from "next/link";
import { createPublicClient } from "@/lib/supabase/public";
import { shippingFoldApplied } from "@/lib/products/pricing";
import { withFoldFallback } from "@/lib/products/fold-columns";
import { CHAIR_SINGLE_TOTAL, chairOfferSavings, chairOfferTotal, parseChairOfferParam } from "@/lib/orders/chair-offer";
import { CHAIR_USE_CARRY, CHAIR_USE_SITTING, CHAIR_USE_SUJUD } from "@/lib/lp/chair-use-images";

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
  "خفيف حوالي 800 جرام ويتشال بإيد واحدة",
];

/** Latin digits, matching the price as written in the ad. */
function fmt(value: number): string {
  return value.toLocaleString("ar-EG-u-nu-latn", { maximumFractionDigits: 2 });
}

export default async function ChairLandingPage({ searchParams }: { searchParams: Promise<{ offer?: string | string[] }> }) {
  const initialQty = parseChairOfferParam((await searchParams).offer);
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

  const folded = shippingFoldApplied(product.shipping_included, product.shipping_fold);
  // Landing-page offer price (549, shipping included) is set in
  // lib/orders/chair-offer.ts and charged server-side; the catalog
  // product price does not drive this page.
  const displayPrice = CHAIR_SINGLE_TOTAL;
  const selectedTotal = chairOfferTotal(initialQty);
  const formattedPrice = fmt(selectedTotal);

  const images = Array.isArray(product.images)
    ? (product.images as unknown as string[]).filter(
        (url): url is string => typeof url === "string" && /^https?:\/\/.+/.test(url),
      )
    : [];
  if (images.length === 0 && product.image_url) images.push(product.image_url);

  return (
    <main className="mx-auto w-full max-w-xl px-4 pb-28 pt-4">
      <TrackViewContent productId={product.id} productName={product.name} price={selectedTotal} />

      <header className="mb-3 flex items-center justify-between">
        <Link href="/" className="text-lg font-extrabold text-navy"><span className="text-brand">Trade</span>Mart</Link>
        <nav className="flex gap-3 text-sm font-bold text-slate-600">
          <Link href="/products">المنتجات</Link>
          <Link href="/cart">السلة</Link>
        </nav>
      </header>

      {images[0] ? (
        <div className="relative aspect-[16/10] w-full overflow-hidden rounded-3xl bg-white sm:aspect-square">
          {/* Hero capped at 1080w via the optimizer: next/image fill
              generated a srcset up to 3840w and mobile browsers preloaded
              that full-size supplier photo, slowing first paint on ad
              clicks. Display width is at most 576px, so 1080 covers 2x. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/_next/image?url=${encodeURIComponent(images[0])}&w=1080&q=70`}
            srcSet={`/_next/image?url=${encodeURIComponent(images[0])}&w=640&q=70 640w, /_next/image?url=${encodeURIComponent(images[0])}&w=1080&q=70 1080w`}
            sizes="(max-width: 640px) 100vw, 576px"
            alt={product.name}
            fetchPriority="high"
            className="absolute inset-0 h-full w-full object-cover"
          />
        </div>
      ) : null}

      <h1 className="mt-4 text-2xl font-extrabold leading-9 text-navy">كرسي صلاة ثابت — تقعد وتسجد عليه كل يوم</h1>
      <p className="mt-2 text-base leading-7 text-slate-600">
        كرسي صلاة بمقعد مبطن وقاعدة معدنية ثابتة، خفيف حوالي 800 جرام ويتشال بإيد واحدة لأي مكان في البيت أو المسجد.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <p className="text-3xl font-extrabold text-brand">
          {formattedPrice} <span className="text-sm font-medium text-slate-500">جنيه شامل الشحن{initialQty > 1 ? ` · ${initialQty} كراسي` : ""}</span>
        </p>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">شحن مجاني</span>
        <span className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white">معاينة قبل الدفع</span>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">الدفع عند الاستلام</span>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">استرجاع/استبدال خلال 14 يوم</span>
      </div>
      <p className="mt-1 text-sm font-bold text-slate-500">قطعة {fmt(chairOfferTotal(1))} · قطعتان {fmt(chairOfferTotal(2))} · 3 قطع {fmt(chairOfferTotal(3))} — شامل الشحن</p>

      <a
        href="#order"
        className="mt-3 block rounded-2xl border-2 border-emerald-100 bg-emerald-50 px-4 py-3 text-center text-sm font-extrabold leading-6 text-emerald-800"
      >
        عرض الكمية: كرسيين بـ{fmt(chairOfferTotal(2))} جنيه (وفّر {fmt(chairOfferSavings(2))}) ·
        3 كراسي للجامع بـ{fmt(chairOfferTotal(3))} جنيه (وفّر {fmt(chairOfferSavings(3))}) — صدقة جارية والشحن مجاني
      </a>

      <p className="mt-3 text-sm font-bold leading-6 text-slate-600">
        معاينة قبل الدفع، والدفع عند الاستلام{folded > 0 ? " والشحن مجاني" : ""}، ومفيش أي دفع مقدمًا.
        بنأكد معاك خلال 24–48 ساعة، والتوصيل بعدها خلال 2–5 أيام عمل.
      </p>

      <a href="#order" className="mt-4 block rounded-2xl bg-brand py-4 text-center text-lg font-extrabold text-white">
        اطلب الآن — الدفع عند الاستلام
      </a>

      <section className="mt-6">
        <h2 className="mb-3 text-xl font-extrabold text-navy">شوفه في الاستخدام</h2>
        <div className="grid grid-cols-3 gap-2">
          {[
            { src: CHAIR_USE_SITTING, label: "جلوس ثابت" },
            { src: CHAIR_USE_SUJUD, label: "سجود" },
            { src: CHAIR_USE_CARRY, label: "يُحمل بيد واحدة" },
          ].map((shot) => (
            <figure key={shot.label} className="overflow-hidden rounded-2xl bg-white">
              <div className="relative aspect-[3/4] w-full">
                <Image src={shot.src} alt={shot.label} fill loading="lazy" sizes="(max-width: 640px) 33vw, 190px" className="object-cover" />
              </div>
              <figcaption className="px-2 py-2 text-center text-xs font-extrabold text-navy">{shot.label}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className="mt-6 rounded-3xl bg-white p-5">
        <h2 className="mb-3 text-xl font-extrabold text-navy">شوف الكرسي في فيديو</h2>
        <video
          className="mx-auto aspect-[9/16] max-h-[520px] w-full max-w-[300px] rounded-2xl bg-black object-cover"
          src="/lp/chair/video"
          // Poster through the Next image optimizer at display size (the
          // video renders at most 300px wide): images[0] is the full-size
          // supplier photo, and loading it again at full size just for a
          // poster wasted mobile data before the visitor ever pressed play.
          poster={
            images[0]
              ? `/_next/image?url=${encodeURIComponent(images[0])}&w=640&q=70`
              : undefined
          }
          controls
          muted
          playsInline
          preload="none"
        />
      </section>

      <section className="mt-6 rounded-3xl bg-white p-5">
        <h2 className="mb-3 text-xl font-extrabold text-navy">اختار العرض</h2>
        <ChairOfferCards initialQty={initialQty} />
        <div className="mt-4 rounded-2xl border-2 border-emerald-200 bg-emerald-50 px-4 py-3 text-center">
          <p className="text-base font-extrabold text-emerald-900">3 كراسي للجامع — صدقة جارية</p>
          <p className="mt-1 text-sm font-bold leading-6 text-emerald-800">حطهم في جامع أو مصلى، وكل مصلي كبير في السن يقعد ويسجد عليهم براحته. 3 كراسي بـ{fmt(chairOfferTotal(3))} جنيه شامل الشحن، مع معاينة قبل الدفع واسترجاع/استبدال خلال 14 يوم.</p>
        </div>
        <p className="mt-3 text-center text-xs font-bold leading-5 text-slate-500">بياناتك بتتدخل مرة واحدة مهما كان العرض، والشحن مجاني.</p>
      </section>

      <h2 className="mb-3 mt-6 text-xl font-extrabold text-navy">المواصفات</h2>
      <ul className="space-y-2">
        {FEATURES.map((f) => (
          <li key={f} className="flex items-center gap-2 rounded-xl bg-white px-4 py-3 font-bold text-navy">
            <span className="text-emerald-600">✓</span> {f}
          </li>
        ))}
      </ul>



      {images.slice(1, 4).map((src) => (
        <div key={src} className="relative mt-4 aspect-square w-full overflow-hidden rounded-3xl bg-white">
          <Image src={src} alt={product.name} fill loading="lazy" sizes="(max-width: 640px) 100vw, 576px" className="object-cover" />
        </div>
      ))}

      <section className="mt-8 rounded-3xl bg-white p-5">
        <h2 className="mb-3 text-xl font-extrabold text-navy">الطلب بيتم إزاي؟</h2>
        <ol className="list-none space-y-2 text-sm font-bold leading-6 text-slate-600">
          <li>1. املأ بياناتك تحت واختار العرض.</li>
          <li>2. هنتابع معاك خلال 24–48 ساعة عن طريق واتساب أو مكالمة تليفونية لتأكيد الطلب.</li>
          <li>3. التوصيل خلال 2–5 أيام عمل بعد التأكيد، تعاين قبل الدفع وتدفع عند الاستلام.</li>
        </ol>
      </section>

      <section className="mt-4 rounded-3xl bg-white p-5">
        <h2 className="mb-3 text-xl font-extrabold text-navy">أسئلة سريعة</h2>
        <div className="space-y-3 text-sm leading-6 text-slate-600">
          <p><strong className="text-navy">الشحن بكام؟</strong> الشحن مجاني، والسعر اللي شايفه هو اللي هتدفعه.</p>
          <p><strong className="text-navy">أدفع إمتى؟</strong> عند الاستلام بس، ومفيش أي دفع مقدمًا.</p>
          <p><strong className="text-navy">أقدر أعاين قبل الدفع؟</strong> أيوه، فيه معاينة قبل الدفع عند الاستلام.</p>
          <p><strong className="text-navy">ينفع أسترجع أو أستبدل؟</strong> أيوه، استرجاع/استبدال خلال 14 يوم.</p>
          <p><strong className="text-navy">ينفع هدية لوالدي أو والدتي؟</strong> أيوه، عملي وخفيف وسهل يتنقل في البيت أو المسجد.</p>
          <p><strong className="text-navy">ينفع أطلب 3 للجامع كصدقة جارية؟</strong> أيوه، اختار عرض 3 كراسي بـ{fmt(chairOfferTotal(3))} جنيه شامل الشحن واكتب عنوان الجامع أو المصلى في الفورم.</p>
          <p><strong className="text-navy">أقدر أطلب أكتر من كرسي؟</strong> أيوه، اختار العرض في الفورم وبياناتك بتتدخل مرة واحدة.</p>
          <p><strong className="text-navy">هتتابعوا معايا إزاي؟</strong> هنتابع معاك خلال 24–48 ساعة عن طريق واتساب أو مكالمة تليفونية لتأكيد الطلب. مفيش أي دفع مقدمًا.</p>
          <p><strong className="text-navy">ينفع يتوصل لوالدي مباشرة؟</strong> أيوه، اكتب عنوانه ورقمه في الفورم والدفع عند الاستلام.</p>
          <p><strong className="text-navy">لازم أكتب كل تفاصيل العنوان؟</strong> لا، الأساسي بس: المحافظة والمركز أو المدينة والشارع أو وصف واضح للمكان. رقم العمارة وأقرب علامة والدور أو الشقة والرقم البديل اختياري.</p>
          <p><strong className="text-navy">إيه اللي بيحصل عند الاستلام؟</strong> بيوصلك الطلب، تعاينه قبل الدفع، وتدفع قيمته عند الاستلام.</p>
        </div>
      </section>

      <section id="order" className="mt-8 scroll-mt-4 rounded-3xl bg-white p-5 shadow-soft">
        <h2 className="mb-1 text-xl font-extrabold text-navy">اطلب دلوقتي</h2>
        <p className="mb-4 text-sm text-slate-500">
          اختار العرض واكتب البيانات الأساسية بس: الاسم ورقم صحيح والمحافظة والمركز والشارع.
          بعد الطلب هنتابع معاك خلال 24–48 ساعة عن طريق واتساب أو مكالمة تليفونية لتأكيد الطلب، والدفع عند الاستلام.
        </p>
        <p className="mb-4 rounded-2xl border-2 border-emerald-100 bg-emerald-50 px-4 py-3 text-center text-sm font-extrabold leading-6 text-emerald-800">
          قطعتين {fmt(chairOfferTotal(2))} بدل {fmt(displayPrice * 2)} — واحدة لوالدك وواحدة لوالدتك، والشحن مجاني
        </p>
        <ChairOrderForm productId={product.id} price={displayPrice} initialQty={initialQty} />
      </section>

      <StickyOrderCta initialQty={initialQty} />
    </main>
  );
}

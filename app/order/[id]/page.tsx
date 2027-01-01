import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import OrderProgress from "@/components/order/OrderProgress";
import { createAdminClient } from "@/lib/supabase/admin";
import { defaultLocale, getDictionary } from "@/i18n";
import { allLinesFolded, round2, storefrontPrice } from "@/lib/products/pricing";

export const metadata: Metadata = {
  title: "تتبع الطلب",
  description: "حالة طلبك وخطوات التوصيل.",
  // Order pages are per-customer and hold PII — never indexable.
  robots: { index: false, follow: false, nocache: true },
};

/**
 * Fresh status on every request: the customer must never see a stale step.
 * (Supabase reads are not `fetch`, so Next cannot infer dynamism from them.)
 */
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatPrice(value: number): string {
  return value.toLocaleString("ar-EG", { maximumFractionDigits: 2 });
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("ar-EG", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function OrderPage({ params }: PageProps<"/order/[id]">) {
  const { id } = await params;
  const dict = getDictionary(defaultLocale);

  // The URL segment IS the credential. Reject anything that is not a UUID
  // before touching the database — no listing, no enumeration, and an
  // unguessable 128-bit id is the only thing standing between a customer and
  // someone else's order.
  if (!UUID_PATTERN.test(id)) {
    notFound();
  }

  const admin = createAdminClient();

  // Narrow column lists on purpose: cost_price and commission are never read
  // here, so they cannot leak into the payload.
  const { data: order, error } = await admin
    .from("orders")
    .select(
      "id, customer_name, phone, country, city, governorate, address, subtotal, shipping_fee, total, status, created_at, updated_at",
    )
    .eq("id", id)
    .maybeSingle();

  if (error || !order) {
    notFound();
  }

  const { data: items } = await admin
    .from("order_items")
    .select("product_id, quantity, price")
    .eq("order_id", id);

  const productIds = [
    ...new Set(
      (items ?? [])
        .map((item) => item.product_id)
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  const { data: products } = productIds.length
    ? await admin
        .from("products")
        .select("id, name, shipping_included, shipping_fold")
        .in("id", productIds)
    : { data: [] };

  const nameById = new Map((products ?? []).map((product) => [product.id, product.name]));
  const productById = new Map((products ?? []).map((product) => [product.id, product]));

  // Same rule the product page and cart use: when every line is a "free
  // shipping" product the customer was shown ONE price with shipping folded in
  // and "free shipping" — so the receipt must say the same thing instead of
  // splitting the folded amount back out as a shipping charge.
  const orderItems = items ?? [];
  const shippingFree = allLinesFolded(
    orderItems.map((item) =>
      item.product_id ? productById.get(item.product_id)?.shipping_included === true : false,
    ),
  );
  const linePrice = (item: (typeof orderItems)[number]): number => {
    const price = Number(item.price);
    if (!shippingFree || !item.product_id) return price;
    const product = productById.get(item.product_id);
    return storefrontPrice(price, product?.shipping_included, product?.shipping_fold);
  };
  const orderTotal = Number(order.total);
  // Any shipping beyond the folded amount (a governorate priced above the
  // default) is shown honestly as its own line rather than hidden.
  const foldedSubtotal = shippingFree
    ? round2(orderItems.reduce((sum, item) => sum + linePrice(item) * item.quantity, 0))
    : Number(order.subtotal);
  const extraShipping = shippingFree ? Math.max(0, round2(orderTotal - foldedSubtotal)) : 0;
  // Bundle-offer orders (/lp/chair): the discounted total is below the
  // folded list price, so show the actual per-chair offer price instead.
  const bundleLinePrice =
    shippingFree && orderItems.length === 1 && foldedSubtotal > orderTotal
      ? round2(orderTotal / Math.max(1, orderItems[0].quantity))
      : null;
  const shownSubtotal = shippingFree ? round2(orderTotal - extraShipping) : Number(order.subtotal);

  const shortId = order.id.slice(0, 8);
  const cancelled = order.status === "cancelled";
  const returned = order.status === "returned";
  const terminal = cancelled || returned;

  return (
    <>
      <Header dict={dict} />

      <main className="flex flex-1 flex-col">
        <section className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6 lg:px-8">
          <div
            className={`mx-auto flex size-16 items-center justify-center rounded-full ${
              terminal ? "bg-rose-100 text-rose-600" : "bg-success/10 text-success"
            }`}
          >
            {terminal ? (
              <svg
                width="30"
                height="30"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            ) : (
              <svg
                width="34"
                height="34"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 12.5l5 5L20 6.5" />
              </svg>
            )}
          </div>

          <div className="mt-5 text-center">
            <h1 className="text-2xl font-extrabold tracking-tight text-navy sm:text-3xl">
              {cancelled ? dict.order.cancelledTitle : returned ? dict.order.returnedTitle : dict.order.successTitle}
            </h1>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500 sm:text-base">
              {cancelled ? dict.order.cancelledBody : returned ? dict.order.returnedBody : dict.order.successBody}
            </p>
          </div>

          <div className="mt-8">
            <OrderProgress status={order.status} dict={dict} />
          </div>

          <div className="mt-6 overflow-hidden rounded-card border border-slate-200/80 bg-white shadow-soft">
            <div className="border-b border-slate-100 px-6 py-5">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                {dict.order.orderNumber}
              </p>
              <p className="mt-1 text-lg font-extrabold text-navy" dir="ltr">
                #{shortId}
              </p>
            </div>

            <dl className="grid gap-x-8 gap-y-4 px-6 py-5 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-bold uppercase tracking-wide text-slate-400">
                  {dict.checkout.name}
                </dt>
                <dd className="mt-1 text-sm font-semibold text-slate-800">
                  {order.customer_name}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-wide text-slate-400">
                  {dict.checkout.phone}
                </dt>
                <dd className="mt-1 text-sm font-semibold text-slate-800" dir="ltr">
                  {order.phone}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-wide text-slate-400">
                  {dict.checkout.city}
                </dt>
                <dd className="mt-1 text-sm font-semibold text-slate-800">
                  {[order.city, order.governorate, order.country]
                    .filter((part): part is string => Boolean(part))
                    .join("، ")}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-wide text-slate-400">
                  {dict.checkout.address}
                </dt>
                <dd className="mt-1 text-sm font-semibold text-slate-800">
                  {order.address}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-bold uppercase tracking-wide text-slate-400">
                  آخر تحديث
                </dt>
                <dd className="mt-1 text-sm font-semibold text-slate-800">
                  {formatDateTime(order.updated_at || order.created_at)}
                </dd>
              </div>
            </dl>

            <ul className="border-t border-slate-100 px-6 py-4">
              {(items ?? []).map((item, index) => (
                <li
                  key={item.product_id ?? index}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <span className="line-clamp-2 text-sm font-semibold text-slate-800">
                    {item.product_id ? (nameById.get(item.product_id) ?? "—") : "—"}
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-slate-500">
                    {formatPrice(bundleLinePrice ?? linePrice(item))} {dict.products.currency} ×{" "}
                    {item.quantity}
                  </span>
                </li>
              ))}
            </ul>

            <div className="border-t border-slate-100 px-6 py-4">
              <div className="flex items-center justify-between gap-4 py-1.5">
                <span className="text-sm font-bold text-slate-700">{dict.cart.subtotal}</span>
                <span className="text-sm font-bold text-slate-800">
                  {formatPrice(shownSubtotal)} {dict.products.currency}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 py-1.5">
                <span className="text-sm font-bold text-slate-700">{dict.cart.shipping}</span>
                {shippingFree && extraShipping === 0 ? (
                  <span className="text-sm font-extrabold text-emerald-700">
                    {dict.products.freeShipping}
                  </span>
                ) : (
                  <span className="text-sm font-bold text-slate-800">
                    {formatPrice(shippingFree ? extraShipping : Number(order.shipping_fee))}{" "}
                    {dict.products.currency}
                  </span>
                )}
              </div>
              <div className="mt-2 flex items-center justify-between gap-4 border-t border-slate-100 py-3">
                <span className="text-base font-extrabold text-navy">{dict.cart.total}</span>
                <span className="text-xl font-extrabold text-brand">
                  {formatPrice(Number(order.total))}
                  <span className="ms-1 text-sm font-medium text-slate-500">
                    {dict.products.currency}
                  </span>
                </span>
              </div>
            </div>
          </div>

          <div className="mt-6 text-center">
            <p className="text-sm leading-6 text-slate-500">{dict.order.paymentNote}</p>
            <Link
              href="/products"
              className="mt-6 inline-flex h-12 items-center justify-center gap-2 rounded-full bg-navy px-8 text-base font-bold text-white transition-colors hover:bg-brand"
            >
              {dict.order.continue}
            </Link>
          </div>
        </section>
      </main>

      <Footer dict={dict} />
    </>
  );
}
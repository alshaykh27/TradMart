"use client";

import { useEffect, useMemo, useState } from "react";
import OrderNowButton from "@/components/OrderNowButton";
import {
  parseProductVariants,
  type ProductVariant,
} from "@/lib/products/variants";
import type { Dictionary } from "@/i18n";

/**
 * Variant selector + buy buttons for the product page.
 *
 * Stored variants render immediately; when none are stored locally the
 * authoritative list is fetched from /api/products/[id]/variants (Safka,
 * server-side) so a multi-variant product never reaches checkout without a
 * customer choice. A single available variant stays automatic.
 */
export default function ProductPurchase({
  productId,
  productName,
  price,
  formattedPrice,
  stock,
  initialVariants,
  dict,
}: {
  productId: string;
  productName: string;
  price: number;
  formattedPrice: string;
  stock: number;
  initialVariants: unknown;
  dict: Dictionary;
}) {
  const [variants, setVariants] = useState<ProductVariant[]>(() =>
    parseProductVariants(initialVariants),
  );
  const [loaded, setLoaded] = useState(
    () => parseProductVariants(initialVariants).length > 0,
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (loaded) return;
    let cancelled = false;
    fetch(`/api/products/${productId}/variants`)
      .then((res) => res.json())
      .then((json: { variants?: ProductVariant[] }) => {
        if (!cancelled && Array.isArray(json.variants)) {
          setVariants(json.variants);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [loaded, productId]);

  const available = useMemo(
    () => variants.filter((variant) => variant.available),
    [variants],
  );
  const needsChoice = available.length > 1;
  const selected = needsChoice
    ? (available.find((variant) => variant.id === selectedId) ?? null)
    : (available[0] ?? null);
  const unavailable =
    stock <= 0 || (loaded && variants.length > 0 && available.length === 0);
  const buyDisabled = unavailable || (needsChoice && !selected);

  const buttons = (
    <>
      <OrderNowButton
        productId={productId}
        dict={dict}
        mode="buy"
        full={false}
        productName={productName}
        price={price}
        selectedVariant={
          needsChoice && selected
            ? { id: selected.id, label: selected.label }
            : null
        }
        disabled={buyDisabled}
      />
      <OrderNowButton
        productId={productId}
        dict={dict}
        mode="add"
        variant="ghost"
        full={false}
        productName={productName}
        price={price}
        selectedVariant={
          needsChoice && selected
            ? { id: selected.id, label: selected.label }
            : null
        }
        disabled={buyDisabled}
      />
    </>
  );

  return (
    <>
      {needsChoice && (
        <fieldset className="mt-6">
          <legend className="text-sm font-extrabold text-navy">
            اختر اللون أو المقاس
          </legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {variants.map((variant) => {
              const active = selectedId === variant.id;
              return (
                <button
                  key={variant.id}
                  type="button"
                  disabled={!variant.available}
                  aria-pressed={active}
                  onClick={() => setSelectedId(variant.id)}
                  className={`rounded-full border px-4 py-2 text-sm font-bold transition-colors ${
                    active
                      ? "border-brand bg-brand text-white"
                      : "border-slate-300 bg-white text-slate-800 hover:border-brand"
                  } disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  {variant.label}
                  {!variant.available ? ` — ${dict.products.notAvailable}` : ""}
                </button>
              );
            })}
          </div>
          {!selected && (
            <p className="mt-2 text-xs font-bold text-rose-600">
              اختر اللون أو المقاس الأول علشان تكمل الطلب
            </p>
          )}
        </fieldset>
      )}

      <div className="mt-7 flex flex-col gap-3 sm:flex-row">{buttons}</div>

      {/* Sticky mobile buy bar, sharing the same variant choice. */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 p-3 shadow-soft backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          <p className="whitespace-nowrap text-lg font-extrabold text-brand">
            {formattedPrice}
            <span className="ms-1.5 text-xs font-medium text-slate-500">
              {dict.products.currency}
            </span>
          </p>
          <div className="flex-1">
            <OrderNowButton
              productId={productId}
              dict={dict}
              mode="buy"
              full
              productName={productName}
              price={price}
              selectedVariant={
                needsChoice && selected
                  ? { id: selected.id, label: selected.label }
                  : null
              }
              disabled={buyDisabled}
            />
          </div>
        </div>
      </div>
    </>
  );
}

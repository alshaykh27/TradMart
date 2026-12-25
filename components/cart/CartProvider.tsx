"use client";

import {
  createContext,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

export type CartItem = {
  productId: string;
  qty: number;
  /** Safka property _id chosen by the customer, when the product has variants. */
  variantId?: string | null;
  variantLabel?: string | null;
};

export function cartItemKey(item: Pick<CartItem, "productId" | "variantId">): string {
  return `${item.productId}:${item.variantId ?? ""}`;
}

type CartContextValue = {
  items: CartItem[];
  count: number;
  add: (productId: string, qty?: number, variant?: { id: string; label: string } | null) => void;
  setQty: (key: string, qty: number) => void;
  remove: (key: string) => void;
  setVariant: (key: string, variant: { id: string; label: string }) => void;
  reset: () => void;
};

const STORAGE_KEY = "tradmart-cart";

const CartContext = createContext<CartContextValue | null>(null);

// Cached, stable references so React never sees a "fresh" array on each call.
const EMPTY: CartItem[] = [];

let cachedItems: CartItem[] = EMPTY;
let cachedRaw: string | null | undefined = undefined; // undefined = not read yet

function parseCart(raw: string): CartItem[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as CartItem[]) : EMPTY;
  } catch {
    // corrupted storage
    return EMPTY;
  }
}

function readRawCart(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // storage unavailable (private mode)
    return null;
  }
}

/**
 * Small external store. The cart is read from localStorage only after hydration
 * (the server snapshot is the cached EMPTY constant), so the server HTML always
 * matches the client's first render.
 */
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): CartItem[] {
  const raw = readRawCart();
  if (cachedRaw === undefined || raw !== cachedRaw) {
    cachedRaw = raw;
    cachedItems = raw === null ? EMPTY : parseCart(raw);
  }
  return cachedItems;
}

function getServerSnapshot(): CartItem[] {
  return EMPTY;
}

function applyUpdate(updater: (prev: CartItem[]) => CartItem[]) {
  cachedItems = updater(cachedItems);
  cachedRaw = JSON.stringify(cachedItems);
  try {
    window.localStorage.setItem(STORAGE_KEY, cachedRaw);
  } catch {
    // storage unavailable (private mode)
  }
  listeners.forEach((listener) => listener());
}

export function CartProvider({ children }: { children: ReactNode }) {
  const items = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      count: items.reduce((sum, item) => sum + item.qty, 0),
      add: (productId: string, qty = 1, variant = null) => {
        const key = cartItemKey({ productId, variantId: variant?.id ?? null });
        applyUpdate((prev) => {
          const found = prev.find((item) => cartItemKey(item) === key);
          if (found) {
            return prev.map((item) =>
              cartItemKey(item) === key ? { ...item, qty: item.qty + qty } : item,
            );
          }
          return [
            ...prev,
            { productId, qty, variantId: variant?.id ?? null, variantLabel: variant?.label ?? null },
          ];
        });
      },
      setQty: (key: string, qty: number) => {
        applyUpdate((prev) => {
          if (qty <= 0) return prev.filter((item) => cartItemKey(item) !== key);
          return prev.map((item) =>
            cartItemKey(item) === key ? { ...item, qty } : item,
          );
        });
      },
      remove: (key: string) => {
        applyUpdate((prev) => prev.filter((item) => cartItemKey(item) !== key));
      },
      setVariant: (key: string, variant: { id: string; label: string }) => {
        applyUpdate((prev) => {
          const current = prev.find((item) => cartItemKey(item) === key);
          if (!current) return prev;
          const nextKey = cartItemKey({ productId: current.productId, variantId: variant.id });
          const clash = prev.find(
            (item) => cartItemKey(item) === nextKey && cartItemKey(item) !== key,
          );
          if (clash) {
            return prev
              .filter((item) => cartItemKey(item) !== key)
              .map((item) =>
                cartItemKey(item) === nextKey
                  ? { ...item, qty: item.qty + current.qty }
                  : item,
              );
          }
          return prev.map((item) =>
            cartItemKey(item) === key
              ? { ...item, variantId: variant.id, variantLabel: variant.label }
              : item,
          );
        });
      },
      reset: () => applyUpdate(() => EMPTY),
    }),
    [items],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used within a CartProvider");
  return context;
}
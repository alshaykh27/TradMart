import "server-only";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { normaliseSocialLinks, type SocialLinks } from "@/lib/social/links";

/**
 * Reads storefront configuration from the single `settings` row.
 *
 * `settings` has RLS enabled with no anon policy, so this must run server-side
 * with the service-role client. Only non-secret values are returned.
 *
 * Shipping is per-governorate (governorate_pricing); the only flat knob left
 * here is an optional markup added on top of Safka's fee (default 0).
 */

export const SETTINGS_ID = "00000000-0000-0000-0000-000000000001";

export type OrderSettings = {
  /** Fixed EGP added on top of the governorate's Safka shipping fee. */
  shippingMarkup: number;
};

export async function getShippingSettings(): Promise<OrderSettings> {
  const admin = createAdminClient();

  const { data, error } = await admin
    .from("settings")
    .select("shipping_markup")
    .eq("id", SETTINGS_ID)
    .maybeSingle();

  if (error || !data) {
    throw new Error("Could not load shipping settings");
  }

  return {
    shippingMarkup: Number(data.shipping_markup) || 0,
  };
}

/**
 * Social/contact links for the storefront footer and the floating WhatsApp
 * button (Phase 13). Never throws: an unreadable row — or a database that has
 * not applied the Phase 13 migration yet — degrades to "no links" rather than
 * taking the storefront down (same philosophy as getPublicMarketingConfig).
 *
 * The values are public by nature (they become hrefs), so nothing here is
 * secret; the RLS-covered read still happens with the service-role client.
 */
/** Cache tag invalidated by PATCH /api/admin/settings after a save. */
export const SOCIAL_SETTINGS_TAG = "social-settings";

/**
 * Cached for 60s so storefront pages can be ISR-cached instead of rendering
 * dynamically on every request (the old `connection()` in Footer forced
 * `private, no-store` on every route). An admin save invalidates the tag
 * immediately; the 60s window is just the backstop.
 */
export const getSocialSettings: () => Promise<SocialLinks> = unstable_cache(
  async (): Promise<SocialLinks> => {
    try {
      const admin = createAdminClient();

      const { data, error } = await admin
        .from("settings")
        .select("facebook_url, whatsapp_number")
        .eq("id", SETTINGS_ID)
        .maybeSingle();

      if (error) return { facebookUrl: null, whatsappNumber: null };
      return normaliseSocialLinks(data);
    } catch {
      return { facebookUrl: null, whatsappNumber: null };
    }
  },
  [SOCIAL_SETTINGS_TAG],
  { revalidate: 60, tags: [SOCIAL_SETTINGS_TAG] },
);
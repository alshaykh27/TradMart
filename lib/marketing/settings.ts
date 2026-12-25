import "server-only";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { SETTINGS_ID } from "@/lib/settings";
import {
  buildPublicConfig,
  cleanMetaTestEventCode,
  normaliseMarketingSettings,
  resolvePlatforms,
  type MarketingPlatforms,
  type MarketingSettings,
  type PublicMarketingConfig,
} from "./config.ts";

/**
 * Server-side access to the marketing pixel settings.
 *
 * `settings` has RLS enabled with no anon/authenticated policy, so this must
 * run server-side with the service-role client.
 *
 * The two access tokens live here and NOWHERE else. They are never returned by
 * a Route Handler, never passed as props to a Client Component (which would
 * serialise them into the RSC payload), and never written into a <script> tag.
 * Only `getPublicMarketingConfig()` — the two Pixel IDs — crosses that line.
 */

const COLUMNS =
  "meta_pixel_id, meta_capi_token, meta_test_event_code, tiktok_pixel_id, tiktok_api_token";

/** Full settings including both access tokens. Server-only callers only. */
export async function getMarketingSettings(): Promise<MarketingSettings> {
  const admin = createAdminClient();

  const { data, error } = await admin
    .from("settings")
    .select(COLUMNS)
    .eq("id", SETTINGS_ID)
    .maybeSingle();

  if (error || !data) {
    throw new Error("Could not load marketing settings");
  }

  const settings = normaliseMarketingSettings(data);
  // Env fallback lets Test Events be enabled without a DB write; the admin
  // setting wins when both are present. Server-only either way.
  if (!settings.metaTestEventCode) {
    settings.metaTestEventCode = cleanMetaTestEventCode(
      process.env.META_TEST_EVENT_CODE,
    );
  }
  return settings;
}

/** Cache tag invalidated by PATCH /api/admin/settings after a save. */
export const PUBLIC_MARKETING_CONFIG_TAG = "public-marketing-config";

/**
 * The storefront projection: Pixel IDs only, and no access tokens. This is the
 * only shape the browser is ever allowed to see.
 *
 * Cached for 60s so storefront pages can be ISR-cached instead of rendering
 * dynamically on every request (the old `connection()` in PixelScripts forced
 * `private, no-store` on every route). The query below selects ONLY the two
 * ID columns, so an access token never even enters this cache entry. An admin
 * save invalidates the tag immediately; the 60s window is just the backstop.
 */
export const getPublicMarketingConfig: () => Promise<PublicMarketingConfig> =
  unstable_cache(
    async (): Promise<PublicMarketingConfig> => {
      try {
        const admin = createAdminClient();
        const { data, error } = await admin
          .from("settings")
          .select("meta_pixel_id, tiktok_pixel_id")
          .eq("id", SETTINGS_ID)
          .maybeSingle();
        if (error || !data) {
          return { metaPixelId: null, tiktokPixelId: null };
        }
        return buildPublicConfig(normaliseMarketingSettings(data));
      } catch {
        // Marketing tracking must never take the storefront down.
        return { metaPixelId: null, tiktokPixelId: null };
      }
    },
    [PUBLIC_MARKETING_CONFIG_TAG],
    { revalidate: 60, tags: [PUBLIC_MARKETING_CONFIG_TAG] },
  );

/** Which platform integrations are currently switched on. */
export async function getMarketingPlatforms(): Promise<MarketingPlatforms> {
  try {
    return resolvePlatforms(await getMarketingSettings());
  } catch {
    return {
      metaPixel: false,
      metaConversionsApi: false,
      tiktokPixel: false,
      tiktokEventsApi: false,
    };
  }
}

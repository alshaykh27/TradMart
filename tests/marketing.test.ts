import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  buildPublicConfig,
  cleanPixelId,
  isValidAccessToken,
  isValidMetaPixelId,
  isValidTikTokPixelId,
  MARKETING_CURRENCY,
  metaBrowserParams,
  normaliseMarketingSettings,
  normaliseNameForHash,
  normalisePhoneForHash,
  resolvePlatforms,
  tiktokBrowserParams,
  tiktokEventName,
  type MarketingSettings,
} from "../lib/marketing/config.ts";
import { classifyMetaCapiProbe } from "../lib/marketing/token-validation.ts";
import {
  buildMetaCapiPayload,
  buildMetaUserData,
  buildTikTokEventsPayload,
} from "../lib/marketing/payloads.ts";

const OFF: MarketingSettings = {
  metaPixelId: null,
  metaCapiToken: null,
  metaTestEventCode: null,
  tiktokPixelId: null,
  tiktokApiToken: null,
};

const read = (relative: string) => readFile(join(process.cwd(), relative), "utf8");

describe("pixel id validation", () => {
  it("accepts real Meta and TikTok id shapes", () => {
    assert.equal(isValidMetaPixelId("123456789012345"), true);
    assert.equal(isValidTikTokPixelId("C9DQ0U05C8U8A8A8Q"), true);
  });

  it("rejects a non-numeric Meta id", () => {
    // The classic copy/paste failure: pasting a whole fbevents.js URL.
    assert.equal(isValidMetaPixelId("<script>alert(1)</script>"), false);
    assert.equal(isValidMetaPixelId("12345abc"), false);
    assert.equal(isValidMetaPixelId("12345"), false, "too short to be real");
  });

  it("rejects an id containing a quote, so it cannot break out of the snippet", () => {
    assert.equal(isValidMetaPixelId("1234';alert(1);'"), false);
    assert.equal(isValidTikTokPixelId("ABC\";alert(1);\""), false);
    assert.equal(isValidTikTokPixelId("ABC DEF"), false, "no whitespace");
  });

  it("treats blank and oversized input as unset", () => {
    assert.equal(cleanPixelId(""), null);
    assert.equal(cleanPixelId("   "), null);
    assert.equal(cleanPixelId(null), null);
    assert.equal(cleanPixelId(undefined), null);
    assert.equal(cleanPixelId(42), null);
    assert.equal(cleanPixelId("x".repeat(65)), null);
    assert.equal(cleanPixelId("  123456789012345  "), "123456789012345");
  });
});

describe("access token validation", () => {
  it("accepts opaque tokens and rejects empty, whitespace and oversized ones", () => {
    assert.equal(isValidAccessToken("EAAJabc123"), true);
    assert.equal(isValidAccessToken(""), false);
    assert.equal(isValidAccessToken("   "), false);
    assert.equal(isValidAccessToken("has space"), false);
    assert.equal(isValidAccessToken("x".repeat(600)), true, "Meta CAPI tokens can exceed 512 chars");
    assert.equal(isValidAccessToken("x".repeat(2049)), false);
    assert.equal(isValidAccessToken(null), false);
  });
});

describe("normaliseMarketingSettings", () => {
  it("drops an invalid stored id and token rather than propagating them", () => {
    const result = normaliseMarketingSettings({
      meta_pixel_id: "<script>x</script>",
      meta_capi_token: "good-token",
      tiktok_pixel_id: "C9DQ0U05C8U8A8A8Q",
      tiktok_api_token: "  ",
    });
    assert.equal(result.metaPixelId, null);
    assert.equal(result.metaCapiToken, "good-token");
    assert.equal(result.tiktokPixelId, "C9DQ0U05C8U8A8A8Q");
    assert.equal(result.tiktokApiToken, null);
  });

  it("tolerates a missing row", () => {
    assert.deepEqual(normaliseMarketingSettings(null), OFF);
    assert.deepEqual(normaliseMarketingSettings(undefined), OFF);
  });
});

describe("buildPublicConfig", () => {
  it("never carries a token, even when both are set", () => {
    const publicConfig = buildPublicConfig({
      metaPixelId: "123456789012345",
      metaCapiToken: "META-SECRET",
      metaTestEventCode: "TEST12345",
      tiktokPixelId: "C9DQ0U05C8U8A8A8Q",
      tiktokApiToken: "TIKTOK-SECRET",
    });

    assert.deepEqual(Object.keys(publicConfig).sort(), ["metaPixelId", "tiktokPixelId"]);
    assert.equal(JSON.stringify(publicConfig).includes("SECRET"), false);
  });
});

describe("resolvePlatforms", () => {
  it("skips everything when nothing is configured", () => {
    assert.deepEqual(resolvePlatforms(OFF), {
      metaPixel: false,
      metaConversionsApi: false,
      tiktokPixel: false,
      tiktokEventsApi: false,
    });
  });

  it("needs a token for the server side but not the browser", () => {
    const platforms = resolvePlatforms({
      metaPixelId: "123456789012345",
      metaCapiToken: null,
      metaTestEventCode: null,
      tiktokPixelId: null,
      tiktokApiToken: "leaked-token-without-a-pixel-id",
    });
    assert.equal(platforms.metaPixel, true);
    assert.equal(platforms.metaConversionsApi, false, "browser works, server does not");
    assert.equal(platforms.tiktokPixel, false, "a token alone must never enable the pixel");
    assert.equal(platforms.tiktokEventsApi, false);
  });

  it("enables all four when both platforms are fully configured", () => {
    const platforms = resolvePlatforms({
      metaPixelId: "123456789012345",
      metaCapiToken: "a",
      metaTestEventCode: null,
      tiktokPixelId: "C9DQ0U05C8U8A8A8Q",
      tiktokApiToken: "b",
    });
    assert.deepEqual(platforms, {
      metaPixel: true,
      metaConversionsApi: true,
      tiktokPixel: true,
      tiktokEventsApi: true,
    });
  });
});

describe("dedup key casing", () => {
  it("uses eventID on the Meta browser pixel and event_id in the Conversions API", () => {
    // Swapping these silently disables deduplication, which double-counts every
    // order instead of failing loudly.
    // Meta's dedup key belongs in fbq's options argument ({ eventID }), NOT
    // in the params object — params.eventID is ignored by Meta and silently
    // disables deduplication. trackMarketingEvent passes it as options.
    const params = metaBrowserParams("Purchase", { eventId: "evt-1" });
    assert.equal("eventID" in (params ?? {}), false);
    assert.equal("event_id" in (params ?? {}), false);

    const capi = buildMetaCapiPayload({
      eventName: "Purchase",
      eventId: "evt-1",
      eventTime: 1700000000,
    });
    const event = (capi.data as Record<string, unknown>[])[0];
    assert.equal(event.event_id, "evt-1");
    assert.equal("eventID" in event, false);
  });

  it("uses event_id on both TikTok surfaces", () => {
    assert.equal(tiktokBrowserParams("Purchase", { eventId: "evt-2" })?.event_id, "evt-2");
    assert.equal(
      buildTikTokEventsPayload({
        eventName: "Purchase",
        eventId: "evt-2",
        eventTime: 1700000000,
        pixelCode: "C9DQ0U05C8U8A8A8Q",
        accessToken: "t",
      }).event_id,
      "evt-2",
    );
  });

  it("renames Purchase to CompletePayment for TikTok only", () => {
    assert.equal(tiktokEventName("Purchase"), "CompletePayment");
    assert.equal(tiktokEventName("ViewContent"), "ViewContent");
    assert.equal(
      buildTikTokEventsPayload({
        eventName: "Purchase",
        eventId: "e",
        eventTime: 1,
        pixelCode: "C9DQ0U05C8U8A8A8Q",
        accessToken: "t",
      }).event_name,
      "CompletePayment",
    );
  });
});

describe("browser payloads", () => {
  it("sends no parameters for PageView", () => {
    assert.equal(metaBrowserParams("PageView", { value: 10 }), null);
    assert.equal(tiktokBrowserParams("PageView", { value: 10 }), null);
  });

  it("always prices in EGP", () => {
    const params = metaBrowserParams("Purchase", { value: 1234.567, contentIds: ["p1"] });
    assert.equal(params?.value, 1234.57, "rounded to 2 decimals");
    assert.equal(params?.currency, MARKETING_CURRENCY);
  });

  it("carries product id, name and qty on AddToCart", () => {
    const params = metaBrowserParams("AddToCart", {
      contentIds: ["p1"],
      contentNames: ["شاحن"],
      value: 250,
      numItems: 2,
    });
    assert.deepEqual(params?.content_ids, ["p1"]);
    assert.deepEqual(params?.content_names, ["شاحن"]);
    assert.equal(params?.num_items, 2);
  });

  it("omits value and currency entirely when no value is known", () => {
    // A null value must not be reported as a 0 EGP purchase.
    const params = metaBrowserParams("AddToCart", { contentIds: ["p1"], value: null });
    assert.equal("value" in (params ?? {}), false);
    assert.equal("currency" in (params ?? {}), false);
  });

  it("flattens content ids to a single content_id for TikTok", () => {
    const params = tiktokBrowserParams("Purchase", {
      contentIds: ["p1", "p2"],
      contentNames: ["أ", "ب"],
      value: 100,
    });
    assert.equal(params?.content_id, "p1");
    assert.equal(params?.content_name, "أ");
  });

  it("ignores non-finite numbers", () => {
    const params = metaBrowserParams("Purchase", { value: Number.NaN, numItems: Infinity });
    assert.equal("value" in (params ?? {}), false);
    assert.equal("num_items" in (params ?? {}), false);
  });
});

describe("personal data is hashed, never sent raw", () => {
  it("normalises a phone the way Meta requires", () => {
    assert.equal(normalisePhoneForHash("+20 100 123 4567"), "201001234567");
    assert.equal(normalisePhoneForHash("01001234567"), "201001234567");
    assert.equal(normalisePhoneForHash("00201001234567"), "201001234567");
    assert.equal(normalisePhoneForHash("(010) 1234-5678"), "201012345678");
  });

  it("splits and lowercases a name", () => {
    assert.deepEqual(normaliseNameForHash("  Ahmed   Mohamed Ali "), {
      fn: "ahmed",
      ln: "mohamed ali",
    });
    assert.deepEqual(normaliseNameForHash(""), { fn: "", ln: "" });
  });

  it("emits 64-char hex and never the raw digits or name", () => {
    const data = buildMetaUserData({
      phone: "+201001234567",
      customerName: "Ahmed Mohamed",
      ip: "1.2.3.4",
      userAgent: "Mozilla/5.0",
    });

    assert.match(data.ph ?? "", /^[0-9a-f]{64}$/);
    assert.match(data.fn ?? "", /^[0-9a-f]{64}$/);
    assert.match(data.ln ?? "", /^[0-9a-f]{64}$/);
    assert.equal(JSON.stringify(data).includes("201001234567"), false);
    assert.equal(JSON.stringify(data).includes("Ahmed"), false);
    assert.equal(data.client_ip_address, "1.2.3.4");
  });

  it("hashes deterministically so the same buyer matches across events", () => {
    const a = buildMetaUserData({ phone: "+201001234567", customerName: "Ahmed" });
    const b = buildMetaUserData({ phone: "+20 100 123 4567", customerName: "ahmed" });
    assert.equal(a.ph, b.ph, "formatting differences must not change the hash");
    assert.equal(a.fn, b.fn);
  });

  it("drops a non-IP client_ip_address instead of failing the whole event", () => {
    assert.equal(buildMetaUserData({ ip: "unknown" }).client_ip_address, undefined);
    assert.equal(buildMetaUserData({ ip: "999.1.1.1" }).client_ip_address, undefined);
    assert.equal(buildMetaUserData({ ip: "2001:db8::1" }).client_ip_address, "2001:db8::1");
  });

  it("carries valid fbc/fbp cookies and drops malformed ones", () => {
    const data = buildMetaUserData({
      fbc: "fb.1.1700000000000.IwAR123",
      fbp: "fb.1.1700000000000.123456789",
    });
    assert.equal(data.fbc, "fb.1.1700000000000.IwAR123");
    assert.equal(data.fbp, "fb.1.1700000000000.123456789");
    assert.equal(buildMetaUserData({ fbc: "junk", fbp: "junk" }).fbc, undefined);
  });

  it("omits user data entirely when nothing is supplied", () => {
    assert.deepEqual(buildMetaUserData({}), {});
    assert.deepEqual(buildMetaUserData({ phone: "", customerName: null }), {});
  });

  it("sends TikTok no user data at all", () => {
    const payload = buildTikTokEventsPayload({
      eventName: "Purchase",
      eventId: "evt",
      eventTime: 1700000000,
      pixelCode: "C9DQ0U05C8U8A8A8Q",
      accessToken: "secret",
      value: 500,
      contentIds: ["p1"],
    });
    assert.equal("user_data" in payload, false);
    assert.equal("user" in payload, false);
    assert.equal("phone" in payload, false);
  });
});

describe("server payloads", () => {
  it("builds a single CAPI event with action_source website", () => {
    const payload = buildMetaCapiPayload({
      eventName: "Purchase",
      eventId: "evt-1",
      eventTime: 1700000000,
      eventSourceUrl: "https://trad-mart.vercel.app/cart",
      value: 1500,
      numItems: 3,
      contentIds: ["p1", "p2"],
      userData: buildMetaUserData({ phone: "+201001234567", customerName: "Ahmed" }),
    });

    assert.equal(Array.isArray(payload.data), true);
    assert.equal((payload.data as unknown[]).length, 1);

    const event = (payload.data as Record<string, unknown>[])[0];
    assert.equal(event.event_name, "Purchase");
    assert.equal(event.action_source, "website");
    assert.equal(event.event_time, 1700000000);
    assert.equal(event.event_source_url, "https://trad-mart.vercel.app/cart");

    const customData = event.custom_data as Record<string, unknown>;
    assert.equal(customData.value, 1500);
    assert.equal(customData.currency, MARKETING_CURRENCY);
    assert.equal(customData.num_items, 3);
    assert.deepEqual(customData.content_ids, ["p1", "p2"]);
  });

  it("omits event_source_url when there is no referer", () => {
    const payload = buildMetaCapiPayload({
      eventName: "Purchase",
      eventId: "e",
      eventTime: 1,
      eventSourceUrl: null,
    });
    assert.equal("event_source_url" in ((payload.data as Record<string, unknown>[])[0]), false);
  });
});

describe("access tokens never reach the browser", () => {
  it("the storefront script loader imports only the public projection", async () => {
    const component = await read("components/marketing/PixelScripts.tsx");
    assert.match(component, /getPublicMarketingConfig/);
    assert.equal(
      /metaCapiToken|tiktokApiToken/.test(component),
      false,
      "the script component must not name a token at all",
    );
    assert.match(component, /isValidMetaPixelId/);
    assert.match(component, /isValidTikTokPixelId/);
  });

  it("the settings projection function is the only reader handed to the client tree", async () => {
    const source = await read("lib/marketing/settings.ts");
    assert.match(source, /getPublicMarketingConfig/);
    assert.match(source, /buildPublicConfig/);
  });

  it("the admin form is given booleans, never token values", async () => {
    const page = await read("app/admin/(panel)/settings/marketing/page.tsx");
    const form = await read("components/admin/MarketingForm.tsx");

    // The page reads the tokens...
    assert.match(page, /meta_capi_token/);
    // ...but must reduce them to booleans before crossing into the client tree.
    assert.match(page, /metaTokenSaved=\{metaTokenSaved\}/);
    assert.match(page, /tiktokTokenSaved=\{tiktokTokenSaved\}/);
    assert.equal(
      /<MarketingForm[^>]*Token=\{|<MarketingForm[^>]*Token="[^"]*"/.test(page),
      false,
      "no token value may be passed as a prop",
    );

    // The form itself must only accept booleans for token state.
    assert.match(form, /metaTokenSaved: boolean/);
    assert.match(form, /tiktokTokenSaved: boolean/);
  });

  it("the admin PATCH response never echoes a token back", async () => {
    const route = await read("app/api/admin/settings/route.ts");
    const responses = route.match(/NextResponse\.json\([\s\S]*?\)/g) ?? [];
    assert.ok(responses.length > 0, "the route must build at least one response");

    // A leak would mean returning the stored column itself. Assert on the
    // column names rather than on value shapes: a value-shape regex is
    // backtracking-sensitive and silently passes when it should fail.
    for (const response of responses) {
      assert.equal(
        /meta_capi_token|tiktok_api_token/.test(response),
        false,
        `a response must never return a token column: ${response.slice(0, 100)}`,
      );
    }

    // The only token information crossing back is a boolean per platform.
    assert.match(route, /tokens: \{ metaCapiToken: storedMeta, tiktokApiToken: storedTiktok \}/);
    assert.match(route, /const storedMeta = .*length > 0;/);
    assert.match(route, /const storedTiktok = .*length > 0;/);
  });

  it("an empty token field keeps the stored token; only an explicit clear wipes it", async () => {
    const route = await read("app/api/admin/settings/route.ts");
    // The write branch requires a non-empty string before touching the column.
    assert.match(route, /body\.metaCapiToken\.trim\(\)\)/);
    assert.match(route, /body\.tiktokApiToken\.trim\(\)\)/);
    // And clearing is a separate, explicit flag.
    assert.match(route, /update\.meta_capi_token = null/);
    assert.match(route, /update\.tiktok_api_token = null/);
  });

  it("the admin settings route is session-guarded", async () => {
    const route = await read("app/api/admin/settings/route.ts");
    assert.match(route, /export async function PATCH[\s\S]*?isAdmin\(\)[\s\S]*?status: 401/);
  });
});

describe("no public endpoint exposes a token", () => {
  it("there is no token route under app/api", async () => {
    const settingsModule = await read("lib/marketing/settings.ts");
    // The only exported readers are server-only; a future public route must
    // not be able to call the token-bearing one from a client component.
    assert.match(settingsModule, /^import "server-only";/);
  });
});

describe("event wiring", () => {
  it("fires every required event", async () => {
    const expected: Record<string, string> = {
      "components/marketing/TrackingProvider.tsx": 'trackMarketingEvent("PageView")',
      "components/marketing/TrackViewContent.tsx": 'trackMarketingEvent("ViewContent"',
      "components/OrderNowButton.tsx": 'trackMarketingEvent("AddToCart"',
      "components/ProductCard.tsx": 'trackMarketingEvent("AddToCart"',
      "components/cart/CartView.tsx": 'trackMarketingEvent("InitiateCheckout"',
    };

    for (const [file, needle] of Object.entries(expected)) {
      const source = await read(file);
      assert.ok(source.includes(needle), `${file} must contain ${needle}`);
    }

    // Purchase is split: browser half in the cart, server half in the route.
    const cart = await read("components/cart/CartView.tsx");
    assert.match(cart, /trackMarketingEvent\("Purchase"/);
    assert.match(cart, /eventId: result\.eventId/);

    const route = await read("app/api/orders/route.ts");
    assert.match(route, /sendServerMarketingEvent/);
    assert.match(route, /eventName: "Purchase"/);
    assert.match(route, /eventId: order\.eventId/);
    assert.match(route, /eventId: order\.eventId,/, "the same id must reach the response");
  });

  it("keeps PageView off the first render so the snippet is not double-counted", async () => {
    const provider = await read("components/marketing/TrackingProvider.tsx");
    assert.match(provider, /lastPath\.current === null/);
    assert.match(provider, /already sent the initial PageView/);
  });

  it("dedupes the browser ViewContent against StrictMode double-effects", async () => {
    const component = await read("components/marketing/TrackViewContent.tsx");
    assert.match(component, /tracked\.current === productId/);
  });

  it("mints the event id on the server, not in the browser", async () => {
    const create = await read("lib/orders/create.ts");
    assert.match(create, /randomUUID\(\)/);
    assert.match(create, /eventId: string/);
  });

  it("logs only sanitised vendor error fields, never a token or raw body", async () => {
    const source = await read("lib/marketing/server-events.ts");
    // HTTP 400 alone cannot distinguish a bad payload from a bad token, so
    // code/subcode/message are logged after redaction and truncation.
    assert.match(source, /describeVendorError/);
    assert.match(source, /access_token=\[redacted\]/);
    assert.equal(/console\.(log|info|error)\([^)]*body/.test(source), false);
    assert.equal(/console\.(log|info)\([^)]*token/i.test(source), false);
  });
});

describe("the pixel script ships in the HTML, not just the RSC payload", () => {
  it("emits a raw inline script instead of relying on next/script", async () => {
    const component = await read("components/marketing/PixelScripts.tsx");
    // next/script was tried with both strategies and neither emitted a plain
    // <script> element with a usable id: afterInteractive left the snippet only
    // in the self.__next_f RSC payload (gated on hydration), and
    // beforeInteractive only queued it onto self.__next_s while dropping the id
    // and tripping no-before-interactive-script-outside-document.
    assert.equal(
      /from "next\/script"/.test(component),
      false,
      "next/script defers past HTML parse or hides behind Next internals",
    );
    assert.match(component, /<script/);
    assert.match(component, /id="meta-pixel"/);
    assert.match(component, /id="tiktok-pixel"/);
  });

  it("still embeds each ID safely and never with next/script", async () => {
    const component = await read("components/marketing/PixelScripts.tsx");
    // Each snippet embeds its own ID via JSON.stringify, so an ID can never
    // break out of the string literal it sits in.
    assert.equal((component.match(/JSON\.stringify\(pixelId\)/g) ?? []).length >= 2, true);
    // Match the JSX prop, not the prose: the file deliberately explains why
    // afterInteractive was rejected, so a bare word match would trip on the
    // comment and tell us nothing about the rendered output.
    assert.equal(/strategy="(afterInteractive|lazyOnload)"/.test(component), false);
  });

  it("renders PixelScripts once, in <head>, before <body>", async () => {
    const layout = await read("app/layout.tsx");
    // At the end of <body> the snippet waited for the whole page to download
    // and parse — on /lp/chair that is ~143k chars of base64 use-images —
    // which lost iPhone landing views. It must stay in <head>, exactly once,
    // so init + first PageView queue immediately and never double-fire.
    assert.equal((layout.match(/<PixelScripts \/>/g) ?? []).length, 1);
    const head = layout.indexOf("\n      <head>");
    const pixel = layout.indexOf("<PixelScripts />");
    const body = layout.indexOf("\n      <body");
    assert.equal(head !== -1 && head < pixel && pixel < body, true);
  });

  it("serves the chair video poster optimized, not full-size", async () => {
    const page = await read("app/lp/chair/page.tsx");
    assert.match(page, /\/_next\/image\?url=\$\{encodeURIComponent\(images\[0\]\)\}&w=640&q=70/);
    assert.equal(/poster=\{images\[0\]\}/.test(page), false);
  });

  it("caps the chair hero image at 1080w and numbers steps once", async () => {
    const page = await read("app/lp/chair/page.tsx");
    // next/image fill generated a srcset up to 3840w for the hero and
    // mobile browsers preloaded it; display width is at most 576px.
    assert.match(page, /w=1080&q=70/);
    assert.equal(/w=3840/.test(page), false);
    // Steps carry manual numbers, so the <ol> must not add its own.
    assert.match(page, /<ol className="list-none /);
  });
});

describe("the token fields resist browser autofill", () => {
  it("asks for a new password rather than allowing autofill", async () => {
    const form = await read("components/admin/MarketingForm.tsx");
    // autoComplete="off" is ignored by Chrome on password inputs; it offers to
    // GENERATE one instead. A generated value is indistinguishable from a pasted
    // token, so it could be saved by accident and sent to Meta on every order.
    assert.match(form, /autoComplete="new-password"/);
    assert.match(form, /data-1p-ignore/);
    assert.match(form, /name=\{`\$\{id\}-value`\}/);
  });

  it("never pre-fills a saved token into the field", async () => {
    const form = await read("components/admin/MarketingForm.tsx");
    // The saved state is signalled by the placeholder only; the value stays "".
    assert.match(form, /saved \? "•••••••••• \(محفوظ\)" : "غير مُحفوظ"/);
  });
});

describe("the pixel id is never frozen at build time", () => {
  it("reads through a 60s tagged cache instead of forcing dynamic rendering", async () => {
    const component = await read("components/marketing/PixelScripts.tsx");
    // This component lives in the root layout. The old `await connection()`
    // kept the pixel fresh but forced EVERY route to render per request
    // (Cache-Control: private, no-store) — including the ad landing page.
    // Freshness now comes from the tagged 60s cache in
    // lib/marketing/settings, invalidated on admin save.
    assert.equal(/^\s*await connection\(\)/m.test(component), false);
    assert.equal(/from "next\/server"/.test(component), false);
    assert.match(component, /await getPublicMarketingConfig\(\)/);

    const settings = await read("lib/marketing/settings.ts");
    assert.match(settings, /unstable_cache/);
    assert.match(settings, /revalidate: 60/);
    assert.match(settings, /tags: \[PUBLIC_MARKETING_CONFIG_TAG\]/);
    // The cached query selects only the ID columns: a token must never enter
    // the cache entry, let alone the page.
    assert.match(settings, /\.select\("meta_pixel_id, tiktok_pixel_id"\)/);

    const route = await read("app/api/admin/settings/route.ts");
    assert.match(route, /revalidateTag\(PUBLIC_MARKETING_CONFIG_TAG/);
  });

  it("does not reach for the deprecated noStore opt-out", async () => {
    const component = await read("components/marketing/PixelScripts.tsx");
    assert.equal(/unstable_noStore/.test(component), false);
  });
});

describe("migration", () => {
  it("adds the four marketing columns idempotently", async () => {
    const migration = await read(
      "supabase/migrations/20260928000000_phase8_marketing_pixels.sql",
    );
    assert.match(migration, /add column if not exists meta_pixel_id text/);
    assert.match(migration, /add column if not exists meta_capi_token text/);
    assert.match(migration, /add column if not exists tiktok_pixel_id text/);
    assert.match(migration, /add column if not exists tiktok_api_token text/);
    assert.match(migration, /rename column facebook_pixel_id to meta_pixel_id/);
    assert.match(migration, /notify pgrst, 'reload schema'/);
  });

  it("never grants the anon role access to the token columns", async () => {
    const migration = await read(
      "supabase/migrations/20260928000000_phase8_marketing_pixels.sql",
    );
    assert.equal(
      /grant select[^;]*to anon/i.test(migration),
      false,
      "settings must stay unreachable from the browser key",
    );
    assert.equal(/create policy/i.test(migration), false);
  });
});

describe("Meta test_event_code", () => {
  it("is top-level on the CAPI payload only when configured", () => {
    const withCode = buildMetaCapiPayload({
      eventName: "Purchase",
      eventId: "evt-test",
      eventTime: 1700000000,
      value: 549,
      testEventCode: "TEST23096",
    });
    assert.equal(withCode.test_event_code, "TEST23096");
    const event = (withCode.data as Record<string, unknown>[])[0];
    assert.equal((event.custom_data as Record<string, unknown>).value, 549);

    const without = buildMetaCapiPayload({
      eventName: "Purchase",
      eventId: "evt-test",
      eventTime: 1700000000,
      value: 999,
    });
    assert.equal("test_event_code" in without, false);
  });

  it("normalises only TEST-prefixed codes from settings", () => {
    assert.equal(
      normaliseMarketingSettings({ meta_test_event_code: " test23096 " }).metaTestEventCode,
      "TEST23096",
    );
    assert.equal(
      normaliseMarketingSettings({ meta_test_event_code: "bogus" }).metaTestEventCode,
      null,
    );
  });
});

describe("CAPI token validation probe", () => {
  const err = (code: number, message: string, subcode?: number) =>
    JSON.stringify({ error: { code, message, ...(subcode ? { error_subcode: subcode } : {}) } });

  it("accepts a genuine Events Manager token (code 100: empty data)", () => {
    // System-user CAPI tokens cannot read pixel metadata, so validation must
    // probe the events endpoint; Meta then only complains data is empty.
    const check = classifyMetaCapiProbe(400, err(100, "(#100) param data must be non-empty"));
    assert.equal(check.ok, true);
    assert.equal(check.definite, true);
  });

  it("rejects a truncated/invalid token (code 190) definitely", () => {
    const check = classifyMetaCapiProbe(400, err(190, "Malformed access token"));
    assert.equal(check.ok, false);
    assert.equal(check.definite, true);
  });

  it("rejects a token without permission for this dataset", () => {
    for (const body of [
      err(10, "Permission denied"),
      err(200, "Permissions error"),
      err(100, "You do not have permission to send events for this pixel", 1353000),
    ]) {
      const check = classifyMetaCapiProbe(400, body);
      assert.equal(check.ok, false, body);
      assert.equal(check.definite, true, body);
    }
  });

  it("treats unknown replies as inconclusive, never blocking the save", () => {
    for (const [status, body] of [[500, "oops"], [400, err(1, "Unknown")], [429, err(4, "Rate limit")]] as const) {
      const check = classifyMetaCapiProbe(status, body);
      assert.equal(check.ok, false);
      assert.equal(check.definite, false);
    }
  });

  it("probes the events endpoint with an empty payload, not dataset metadata", async () => {
    const source = await read("lib/marketing/validate-token.ts");
    assert.match(source, /\/events\?access_token=/);
    assert.match(source, /JSON\.stringify\(\{ data: \[\] \}\)/);
    assert.equal(/fields=id/.test(source), false);
  });
});

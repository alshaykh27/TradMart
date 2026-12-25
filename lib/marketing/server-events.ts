import "server-only";
import { getMarketingSettings } from "./settings.ts";
import { buildMetaCapiPayload, buildTikTokEventsPayload, type MetaUserData } from "./payloads.ts";
import type { StandardEvent } from "./config.ts";

/**
 * Server-side conversion events: Meta Conversions API and TikTok Events API.
 *
 * These exist for deduplication. The browser pixel fires the same event with
 * the same event id, and the platform collapses the pair into a single
 * conversion. That is why the id is minted once server-side in
 * lib/orders/create.ts and then handed to both senders AND returned to the
 * browser — if the two halves disagree, the merchant gets double-counted
 * conversions instead of a deduplicated one.
 *
 * A platform with no Pixel ID, or no matching access token, is skipped
 * silently. Nothing here throws: a conversion-tracking failure must never fail
 * an order that has already been persisted.
 */

const META_GRAPH_VERSION = "v21.0";
const META_ENDPOINT = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
const TIKTOK_ENDPOINT = "https://api.tiktokeventsapi.com/v1.3/event/track/";

/** A mis-typed token or a slow vendor must not hold up the checkout response. */
const REQUEST_TIMEOUT_MS = 4000;

export type ServerEventOutcome = {
  sent: boolean;
  platform: "meta" | "tiktok";
  detail?: string;
};

export type ServerMarketingEvent = {
  eventName: StandardEvent;
  eventId: string;
  eventSourceUrl?: string | null;
  currency?: string | null;
  value?: number | null;
  numItems?: number | null;
  contentIds?: string[] | null;
  contentNames?: string[] | null;
  userData?: MetaUserData;
};

/**
 * Fans one event out to every configured server-side platform. Returns one
 * outcome per platform that was actually attempted; unconfigured platforms are
 * simply absent from the result.
 */
export async function sendServerMarketingEvent(
  event: ServerMarketingEvent,
): Promise<ServerEventOutcome[]> {
  const settings = await getMarketingSettings();
  const eventTime = Math.floor(Date.now() / 1000);
  const results: ServerEventOutcome[] = [];

  if (!settings.metaPixelId || !settings.metaCapiToken) {
    console.warn(
      `[marketing] meta server event skipped: event=${event.eventName} pixel_missing=${!settings.metaPixelId} token_missing=${!settings.metaCapiToken}`,
    );
  }
  if (settings.metaPixelId && settings.metaCapiToken) {
    const url =
      `${META_ENDPOINT}/${encodeURIComponent(settings.metaPixelId)}` +
      `/events?access_token=${encodeURIComponent(settings.metaCapiToken)}`;

    results.push(
      await postJson(
        "meta",
        url,
        buildMetaCapiPayload({
          eventName: event.eventName,
          eventId: event.eventId,
          eventTime,
          eventSourceUrl: event.eventSourceUrl,
          currency: event.currency,
          value: event.value,
          numItems: event.numItems,
          contentIds: event.contentIds,
          userData: event.userData,
          testEventCode: settings.metaTestEventCode,
        }),
        // Safe diagnostics only: never the token or the test code itself.
        // test_code_present proves whether the event was routed to Test
        // Events or to the live dataset — the 2026-12-25 Purchase was
        // accepted (events_received=1) yet invisible in Test Events, and
        // the old log line could not tell which dataset it landed in.
        `event=${event.eventName} event_id=${event.eventId} pixel=${settings.metaPixelId} value=${event.value ?? ""} test_code_present=${settings.metaTestEventCode ? "true" : "false"}`,
      ),
    );
  }

  if (settings.tiktokPixelId && settings.tiktokApiToken) {
    results.push(
      await postJson(
        "tiktok",
        TIKTOK_ENDPOINT,
        buildTikTokEventsPayload({
          eventName: event.eventName,
          eventId: event.eventId,
          eventTime,
          pixelCode: settings.tiktokPixelId,
          accessToken: settings.tiktokApiToken,
          currency: event.currency,
          value: event.value,
          numItems: event.numItems,
          contentIds: event.contentIds,
          contentNames: event.contentNames,
        }),
      ),
    );
  }

  return results;
}

async function postJson(
  platform: ServerEventOutcome["platform"],
  url: string,
  payload: Record<string, unknown>,
  logContext = "",
): Promise<ServerEventOutcome> {
  const context = logContext ? ` ${logContext}` : "";
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const body = await response.text().catch(() => "");
    if (!response.ok) {
      // Meta returns HTTP 400 for both payload and token problems; the error
      // object is the only thing that tells them apart. Log its code/subcode/
      // message, sanitised and truncated, never the raw body or the token.
      const detail = `HTTP ${response.status} ${describeVendorError(body)}`.trim();
      console.error(`[marketing] ${platform} server event failed:${context} ${detail}`);
      return { sent: false, platform, detail };
    }

    const receipt = describeVendorReceipt(body);
    if (receipt) {
      console.info(`[marketing] ${platform} server event accepted:${context} ${receipt}`);
    }
    return { sent: true, platform };
  } catch (error) {
    const detail = error instanceof Error ? error.name : "request-failed";
    console.error(`[marketing] ${platform} server event failed:${context} ${detail}`);
    return { sent: false, platform, detail };
  }
}

/** Extracts code/subcode/message from a vendor error body, safely. */
function describeVendorError(body: string): string {
  try {
    const parsed = JSON.parse(body) as {
      error?: { code?: unknown; error_subcode?: unknown; message?: unknown };
    };
    const err = parsed.error;
    if (!err) return "";
    const parts: string[] = [];
    if (typeof err.code === "number") parts.push(`code=${err.code}`);
    if (typeof err.error_subcode === "number") {
      parts.push(`subcode=${err.error_subcode}`);
    }
    if (typeof err.message === "string") {
      const message = err.message
        .replace(/access_token=[^\s&]+/gi, "access_token=[redacted]")
        .replace(/\s+/g, " ")
        .slice(0, 240);
      parts.push(`message="${message}"`);
    }
    return parts.join(" ");
  } catch {
    return "";
  }
}

/** Meta returns events_received even on HTTP 200; log it as the receipt. */
function describeVendorReceipt(body: string): string {
  try {
    const parsed = JSON.parse(body) as {
      events_received?: unknown;
      messages?: unknown;
    };
    if (typeof parsed.events_received !== "number") return "";
    const rawMessages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const messages = rawMessages.length;
    // Meta warnings (messages[]) can name why an accepted event is not
    // visible where expected; log sanitised text, not just the count.
    const messageText = rawMessages
      .filter((m): m is string => typeof m === "string")
      .map((m) => m.replace(/access_token=[^\s&]+/gi, "access_token=[redacted]").replace(/\s+/g, " ").slice(0, 200))
      .join(" | ");
    return `events_received=${parsed.events_received} messages=${messages}${messageText ? ` message_text="${messageText}"` : ""}`;
  } catch {
    return "";
  }
}

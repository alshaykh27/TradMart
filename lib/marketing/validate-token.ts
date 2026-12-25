import "server-only";
import {
  classifyMetaCapiProbe,
  type MetaCapiTokenCheck,
} from "./token-validation.ts";

/**
 * Verifies a Meta CAPI access token against the dataset before it is saved.
 *
 * Root cause this prevents: a truncated/mis-copied token was saved in admin
 * (field showed "محفوظ") and every server Purchase then failed with Meta
 * HTTP 400 code=190 "Malformed access token", invisible to the merchant.
 *
 * The probe posts an empty payload to the events endpoint itself, sending no
 * event. Reading the dataset object instead would reject every genuine
 * Events Manager token: those system-user tokens may send events but cannot
 * read pixel metadata ("(#100) Missing Permission").
 *
 * Only a definite Meta rejection (invalid token, or no permission for this
 * dataset) blocks the save; an inconclusive reply or network failure allows
 * it and is logged with Meta's sanitised code/message, never the token.
 */
export async function validateMetaCapiToken(
  pixelId: string,
  token: string,
): Promise<MetaCapiTokenCheck> {
  try {
    const url =
      `https://graph.facebook.com/v21.0/${encodeURIComponent(pixelId)}` +
      `/events?access_token=${encodeURIComponent(token)}`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: [] }),
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    const body = await response.text().catch(() => "");
    const check = classifyMetaCapiProbe(response.status, body);
    if (!check.ok) {
      console.error(
        `[marketing] CAPI token validation ${check.definite ? "rejected" : "inconclusive"}: ${check.detail ?? "no detail"}`,
      );
    }
    return check;
  } catch (error) {
    console.error(
      "[marketing] CAPI token validation unreachable:",
      error instanceof Error ? error.name : "request-failed",
    );
    return { ok: false, definite: false, detail: "unreachable" };
  }
}

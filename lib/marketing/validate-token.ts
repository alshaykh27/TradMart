import "server-only";

/**
 * Verifies a Meta CAPI access token against the dataset before it is saved.
 *
 * Root cause this prevents: a truncated/mis-copied token was saved in admin
 * (field showed "محفوظ") and every server Purchase then failed with Meta
 * HTTP 400 code=190 "Malformed access token", invisible to the merchant.
 *
 * Only a definite Meta rejection blocks the save; a network failure allows
 * it (the merchant may be saving during a Meta outage) and is logged.
 */
export async function validateMetaCapiToken(
  pixelId: string,
  token: string,
): Promise<{ ok: boolean; definite: boolean; detail?: string }> {
  try {
    const url =
      `https://graph.facebook.com/v21.0/${encodeURIComponent(pixelId)}` +
      `?fields=id&access_token=${encodeURIComponent(token)}`;
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (response.ok) return { ok: true, definite: true };
    const body = await response.text().catch(() => "");
    let code: number | undefined;
    try {
      code = (JSON.parse(body) as { error?: { code?: number } }).error?.code;
    } catch {
      // non-JSON error body: treat as definite only on 400/401/403
    }
    const definite =
      code === 190 || response.status === 400 || response.status === 401 || response.status === 403;
    return {
      ok: false,
      definite,
      detail: `HTTP ${response.status}${code ? ` code=${code}` : ""}`,
    };
  } catch (error) {
    console.error(
      "[marketing] CAPI token validation unreachable:",
      error instanceof Error ? error.name : "request-failed",
    );
    return { ok: false, definite: false, detail: "unreachable" };
  }
}

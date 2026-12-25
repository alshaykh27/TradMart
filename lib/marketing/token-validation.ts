export type MetaCapiTokenCheck = {
  ok: boolean;
  definite: boolean;
  detail?: string;
};

/**
 * Classifies Meta's reply to an empty Conversions API probe
 * (`POST /{dataset}/events` with `{ data: [] }`, which sends no event).
 *
 * A token minted in Events Manager is a system-user token scoped to sending
 * events: it cannot read pixel metadata, so `GET /{dataset}?fields=id`
 * answers "(#100) Missing Permission" for a perfectly good token. Probing the
 * events endpoint instead separates the cases by error code:
 * - code 100 ("param data must be non-empty"): token accepted for this
 *   dataset — the only complaint is the deliberately empty payload.
 * - code 190: token itself invalid/truncated/revoked — definite rejection.
 * - code 10 / 200-299 / subcode 1353000: token valid but not permitted to
 *   send to this dataset — definite rejection.
 * Anything else is inconclusive and must not block the save.
 */
export function classifyMetaCapiProbe(
  status: number,
  body: string,
): MetaCapiTokenCheck {
  if (status >= 200 && status < 300) return { ok: true, definite: true };

  let code: number | undefined;
  let subcode: number | undefined;
  let message = "";
  try {
    const err = (
      JSON.parse(body) as {
        error?: { code?: unknown; error_subcode?: unknown; message?: unknown };
      }
    ).error;
    if (typeof err?.code === "number") code = err.code;
    if (typeof err?.error_subcode === "number") subcode = err.error_subcode;
    if (typeof err?.message === "string") {
      message = err.message
        .replace(/access_token=[^\s&]+/gi, "access_token=[redacted]")
        .replace(/\s+/g, " ")
        .slice(0, 240);
    }
  } catch {
    // Non-JSON body: inconclusive below.
  }

  const detail =
    `HTTP ${status}` +
    (code !== undefined ? ` code=${code}` : "") +
    (subcode !== undefined ? ` subcode=${subcode}` : "") +
    (message ? ` message="${message}"` : "");

  if (code === 190) return { ok: false, definite: true, detail };
  if (
    code === 10 ||
    (code !== undefined && code >= 200 && code <= 299) ||
    subcode === 1353000
  ) {
    return { ok: false, definite: true, detail };
  }
  if (code === 100) return { ok: true, definite: true, detail };
  return { ok: false, definite: false, detail };
}

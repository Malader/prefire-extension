// Backend base-URL validation/normalization.
//
// The backend base URL is user-configurable in the options page. We only ever
// fetch from it, so it must be an http(s) origin; anything else (javascript:,
// ftp:, garbage) is rejected before it reaches storage.

/**
 * Validate and normalize a user-supplied backend base URL.
 *
 * Trims the input, parses it with `new URL(...)`, and returns the normalized
 * `origin + pathname` (without a trailing slash) ONLY when the protocol is
 * `http:` or `https:`. Returns null for any other protocol, an unparseable
 * value, or empty input.
 */
export function normalizeBackendUrl(raw: string): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  // origin + pathname keeps a meaningful base path (e.g. /api) but drops query
  // and hash. Strip a trailing slash so callers can append "/replay" etc.
  const path = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${path}`;
}

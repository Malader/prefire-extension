// Shared HTML/URL sanitization helpers.
//
// All dynamic data (FACEIT nicknames, avatars, backend summary text, warnings)
// flows through innerHTML in the overlays, so it MUST be escaped first. These
// helpers were previously duplicated across render/ and content/ files; they are
// consolidated here so there is a single, audited implementation.

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/**
 * Escape a string for safe interpolation into HTML text content (and, since it
 * also escapes both quote characters, into double- or single-quoted attribute
 * values). Escapes `& < > " '`.
 */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]!);
}

/**
 * Escape a string for use inside an HTML attribute value. Identical to
 * {@link escapeHtml} (both quote characters are escaped), kept as a separate
 * name so call sites document intent.
 */
export function escapeAttr(s: string): string {
  return escapeHtml(s);
}

/**
 * Alias of {@link escapeHtml}; the overlay shell historically called this
 * `escapeText`. Kept exported for parity with existing call sites.
 */
export const escapeText = escapeHtml;

/**
 * Only allow http(s) or data-image avatar URLs into a `src` attribute OR a CSS
 * `url('...')` context. Returns the trimmed URL when it is a safe image source,
 * otherwise null. Rejects `javascript:`, `data:text/html`, `file:`, relative
 * paths and empty input.
 *
 * Beyond the scheme allowlist it also rejects any URL containing characters that
 * could break out of an HTML attribute or a CSS `url('...')` string, quotes,
 * parentheses, angle brackets, backslash, backtick, or whitespace. (HTML-entity
 * escaping is NOT sufficient for the CSS case: the browser HTML-decodes the
 * `style` attribute before the CSS parser runs, so an escaped quote would be
 * decoded back and still close the `url(...)`.) Legitimate avatar URLs, CDN
 * `https://…` links and base64 `data:image/…` payloads, never contain these.
 */
export function safeAvatarUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  const trimmed = u.trim();
  if (!/^(https?:|data:image\/)/i.test(trimmed)) return null;
  if (/[\s'"()<>\\`]/.test(trimmed)) return null;
  return trimmed;
}

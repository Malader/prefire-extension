const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]!);
}

export function escapeAttr(s: string): string {
  return escapeHtml(s);
}

export const escapeText = escapeHtml;

export function safeAvatarUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  const trimmed = u.trim();
  if (!/^(https?:|data:image\/)/i.test(trimmed)) return null;
  if (/[\s'"()<>\\`]/.test(trimmed)) return null;
  return trimmed;
}

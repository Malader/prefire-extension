import { CONTEXT_INVALIDATED_ERROR, EXTENSION_DISABLED_ERROR } from "./messaging";
import { t } from "./i18n";

/**
 * The single translator from internal errors to short, friendly UI text.
 *
 * Raw strings such as "getPlayerProfile failed: 500 Internal Server Error" or
 * "Failed to fetch" are diagnostic information: they go to console.warn and
 * NEVER reach the DOM. Every place that renders an error must put the text
 * through this function; internally (res.error, p.error and so on) errors stay
 * raw, for logs.
 */
export function humanizeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  if (raw) {
    // The console is the only place a raw error text is visible.
    console.warn("[prefire] error:", raw);
  }
  const low = raw.toLowerCase();

  // Detached content script: the extension reloaded underneath the tab.
  if (raw === CONTEXT_INVALIDATED_ERROR || low.includes("extension context invalidated")) {
    return t("err.contextInvalidated");
  }
  if (raw === EXTENSION_DISABLED_ERROR) {
    return t("err.disabled");
  }
  if (raw === "PROFILE_NOT_FOUND") {
    return t("err.profileNotFound");
  }

  // HTTP statuses thrown by backend-api.ts.
  const status = /(?:^|[^0-9])([45]\d\d)(?:[^0-9]|$)/.exec(raw)?.[1];
  if (status === "404") return t("err.notFound");
  if (status === "429") return t("err.tooManyRequests");
  if (status?.startsWith("5")) return t("err.serviceUnavailable");
  if (status) return t("err.fetchFailed");

  // Network failures: fetch, timeouts, and broken message ports.
  if (
    low.includes("failed to fetch") ||
    low.includes("networkerror") ||
    low.includes("network error") ||
    low.includes("timed out") ||
    low.includes("timeout") ||
    low.includes("abort") ||
    low.includes("message port closed") ||
    low.includes("receiving end does not exist")
  ) {
    return t("err.serviceUnavailable");
  }

  return t("err.generic");
}

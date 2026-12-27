import { CONTEXT_INVALIDATED_ERROR, EXTENSION_DISABLED_ERROR } from "./messaging";
import { t } from "./i18n";

export function humanizeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const low = raw.toLowerCase();
  if (raw === CONTEXT_INVALIDATED_ERROR || low.includes("extension context invalidated")) {
    return t("err.contextInvalidated");
  }
  if (raw === EXTENSION_DISABLED_ERROR) {
    return t("err.disabled");
  }
  if (raw === "PROFILE_NOT_FOUND") {
    return t("err.profileNotFound");
  }
  const status = /(?:^|[^0-9])([45]\d\d)(?:[^0-9]|$)/.exec(raw)?.[1];
  if (status === "404") return t("err.notFound");
  if (status === "429") return t("err.tooManyRequests");
  if (status?.startsWith("5")) return t("err.serviceUnavailable");
  if (status) return t("err.fetchFailed");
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

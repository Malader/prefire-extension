import {
  SENTRY_DSN as SENTRY_DSN_CONST,
  TELEMETRY_BASE_URL as TELEMETRY_BASE_URL_CONST,
} from "./constants";

// Cast to string so TypeScript doesn't narrow the empty-string literals to
// `never` after the early-return guard below.
const SENTRY_DSN: string = SENTRY_DSN_CONST;
const TELEMETRY_BASE_URL: string = TELEMETRY_BASE_URL_CONST;

/**
 * Initialise the Sentry browser client for a given extension context
 * (e.g. "background", "content", "options"). No-op when SENTRY_DSN is empty,
 * so the extension ships with Sentry fully dormant. Envelopes are tunnelled
 * through the telemetry service so we don't need Sentry's host in
 * host_permissions and ad-blockers can't drop them.
 *
 * NOTE (MV3): when a DSN is eventually set, validate that @sentry/browser's
 * default transport works inside the service worker (no `window`/DOM there).
 * If it doesn't, swap in a fetch-based transport before going live. The
 * `void initSentry(...)` call sites swallow a rejected init, so a SW
 * incompatibility cannot crash the worker, it would only silently disable
 * background error capture.
 */
export async function initSentry(context: string): Promise<void> {
  if (!SENTRY_DSN) return;
  const Sentry = await import("@sentry/browser");
  Sentry.init({
    dsn: SENTRY_DSN,
    environment: "production",
    tunnel: TELEMETRY_BASE_URL
      ? `${TELEMETRY_BASE_URL.replace(/\/+$/, "")}/v1/sentry-tunnel`
      : undefined,
    integrations: [],
    tracesSampleRate: 0,
    initialScope: { tags: { context } },
  });
}

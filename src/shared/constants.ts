// The Prefire backend. This is the only server the extension talks to: every
// network request in the codebase goes through it, including FACEIT Data API
// lookups (see src/background/backend-api.ts). src/manifest.ts derives the
// host permission from this constant, so the manifest can never grant access
// to a host that is not declared here.
//
// Local development: unpacked builds get a "Developer" zone in the options page
// where this URL can be pointed at a locally running backend.
export const DEFAULT_BACKEND_URL = "https://api.prefirecs.com";

// Additional origins retried when the primary one cannot be reached. Empty by
// default; the extension works entirely without them.
export const BACKEND_FALLBACK_URLS: readonly string[] = [];

// ─── Community links (options rail footer) ───
// The visible label is derived from SITE_URL with the scheme stripped, so both
// the href and the label follow a change here.
export const SITE_URL = "https://prefirecs.com";
export const TELEGRAM_URL = "https://t.me/prefirecs";
// Public source repository, the rail's GitHub icon points here.
export const GITHUB_URL = "https://github.com/Malader/prefire-extension";
// Community Discord invite. Clearing this string back to "" demotes the rail
// icon to a disabled stub with a localised "coming soon" tooltip.
export const DISCORD_URL = "https://discord.gg/F9tDdEsjMj";

/**
 * Storage key for the typed `ExtensionSettings` blob owned by the background
 * service worker. Exported so content scripts can subscribe to
 * `chrome.storage.onChanged` for this key (e.g. live auto-accept toggling)
 * without going through a message round-trip.
 */
export const SETTINGS_STORAGE_KEY = "prefire_settings_v1";

/**
 * Storage key used by the auto-accept content script to broadcast a user cancel
 * to every open FACEIT tab and window. The value is a timestamp, so each cancel
 * writes a fresh value and every copy of the script kills its own pending
 * countdown. Without this, a second FACEIT window would accept the match the
 * user just cancelled.
 */
export const AUTO_ACCEPT_CANCEL_SYNC_KEY = "prefire.autoAcceptCancelledAt";

// ─── Auto-accept delay (countdown before clicking "Ready") ───
// `autoAcceptDelaySeconds` drives the countdown shown when a match is found.
// 0 = click immediately, with no countdown and no window to cancel in.
export const AUTO_ACCEPT_DELAY_MIN_SECONDS = 0;
export const AUTO_ACCEPT_DELAY_MAX_SECONDS = 10;
export const AUTO_ACCEPT_DELAY_DEFAULT_SECONDS = 3;

export const SUPPORTED_PHASES = [
  "opening_grid_ct",
  "opening_grid_t",
  "mid_grid_ct",
  "mid_grid_t",
  "late_grid_ct",
  "late_grid_t",
] as const;

export type SupportedPhase = (typeof SUPPORTED_PHASES)[number];

export const DEFAULT_PHASE_FOR_HEATMAP: SupportedPhase = "opening_grid_ct";

/**
 * Maps covered by the beta (lowercase). Every other map still gets a tab, but
 * it sits after these, is inactive, and says it is coming later.
 */
export const BETA_MAPS: ReadonlySet<string> = new Set(["mirage"]);

/** Known FACEIT map id → human display name overrides. */
const MAP_DISPLAY_OVERRIDES: Record<string, string> = {
  de_dust2: "Dust2",
  de_cbble: "Cobblestone",
};

/**
 * Convert a FACEIT internal map id (e.g. "de_mirage") to a display name
 * (e.g. "Mirage"). Unknown ids are stripped of a leading game prefix and
 * title-cased. Returns the input unchanged when it has no recognisable form.
 */
export function faceitMapToDisplay(mapId: string): string {
  if (!mapId) return mapId;
  const lower = mapId.toLowerCase();
  if (MAP_DISPLAY_OVERRIDES[lower]) return MAP_DISPLAY_OVERRIDES[lower];
  const stripped = lower.replace(/^(de|cs)_/, "");
  if (!stripped) return mapId;
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

/**
 * Match a FACEIT map id against a list of backend map names and return the
 * backend's exact name when found (case-insensitive, matching either the raw
 * id or the derived display name). Returns null when no map matches.
 */
export function resolveBackendMapName(
  mapId: string,
  backendMapNames: readonly string[],
): string | null {
  if (!mapId) return null;
  const candidates = new Set([
    mapId.toLowerCase(),
    faceitMapToDisplay(mapId).toLowerCase(),
  ]);
  for (const name of backendMapNames) {
    if (candidates.has(name.toLowerCase())) return name;
  }
  return null;
}

// ─── Telemetry and error reporting: DORMANT BY DEFAULT ───
// Both values are empty, which means the extension sends no analytics events,
// no heartbeat and no crash reports, and never contacts a telemetry host at
// all. Setting them requires adding the origin to host_permissions in
// src/manifest.ts and rebuilding, so telemetry can never be switched on
// silently in an installed build.
//
// The bare empty-string literals are deliberate (not annotated `: string`):
// the literal type lets the bundler prove the `if (!SENTRY_DSN) return` guard
// in src/shared/sentry.ts always returns, so @sentry/browser is tree-shaken
// out of the shipped bundle entirely.
export const TELEMETRY_BASE_URL = "";
export const SENTRY_DSN = "";

export const TELEMETRY_FLUSH_INTERVAL_MIN = 0.5; // chrome.alarms min granularity ~30s
export const HEARTBEAT_INTERVAL_MIN = 1;
export const ONLINE_POLL_INTERVAL_MS = 30_000;
export const TELEMETRY_FLUSH_THRESHOLD = 20;
export const TELEMETRY_MAX_QUEUE = 200;

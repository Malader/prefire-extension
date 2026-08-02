import { DEFAULT_BACKEND_URL } from "../shared/constants";
import type { LanguageCode } from "../shared/i18n/registry";

/** Settings key shared with background/settings.ts. */
const SETTINGS_KEY = "prefire_settings_v1";

/** Resolve the configured backend base URL (falls back to the default). */
export async function resolveBackendUrl(): Promise<string> {
  try {
    const got = await chrome.storage.local.get(SETTINGS_KEY);
    const raw = got?.[SETTINGS_KEY] as { backendUrl?: string } | undefined;
    return (raw?.backendUrl || DEFAULT_BACKEND_URL).replace(/\/+$/, "");
  } catch {
    return DEFAULT_BACKEND_URL.replace(/\/+$/, "");
  }
}

export interface ReplayLaunchOpts {
  /** Backend base URL, e.g. http://127.0.0.1:8000 (no trailing slash needed). */
  backendBase: string;
  /** FACEIT nickname of the player to profile. */
  player: string;
  /** FACEIT player GUID. Preferred over the nickname for the URL `player=`
   * param: the backend's stored nickname goes stale when the player renames
   * on FACEIT, the GUID never does (the backend resolves both). */
  playerId?: string;
  /** Map name, e.g. "mirage". */
  map: string;
  /** Optional steam id to disambiguate the player. */
  steamId?: string;
  /** Number of recent matches to animate (default 5). */
  n?: number;
  /** Render the viewer chrome-less for hosting in an iframe (`embed=1`). */
  embed?: boolean;
  /** Appended as `v=`: the backend serves the viewer as a static file, and
   * without a buster the browser happily keeps serving a stale cached copy. */
  cacheBust?: string;
  /** UI language for the replay page (appended as `&lang=`). The other repo's
   * replay page reads `?lang=`; codes are exactly `ru`/`en`. Keeps the embedded
   * map in the same language as the extension UI. */
  lang?: LanguageCode;
}

/**
 * Build the tactical-replay viewer URL for a player + map. `player=` carries
 * the FACEIT GUID when known, the nickname otherwise. Returns null when
 * required params (player identity/map) are empty so the caller can avoid
 * opening a broken link.
 */
export function buildReplayUrl(opts: ReplayLaunchOpts): string | null {
  const player = opts.player.trim();
  const playerId = opts.playerId?.trim() ?? "";
  const map = opts.map.trim();
  if ((!player && !playerId) || !map) return null;
  const base = opts.backendBase.replace(/\/+$/, "");
  const n = Math.max(1, Math.floor(opts.n ?? 5));
  const q = new URLSearchParams({
    player: playerId || player,
    map,
    n: String(n),
  });
  if (opts.steamId) q.set("steam_id", opts.steamId);
  if (opts.embed) q.set("embed", "1");
  if (opts.cacheBust) q.set("v", opts.cacheBust);
  if (opts.lang) q.set("lang", opts.lang);
  return `${base}/replay?${q.toString()}`;
}

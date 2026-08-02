import type {
  PlayerMapProfileResponse,
  PublicMapsListResponse,
} from "./api-types";
import type { InlinePlayer } from "../content/room/room-inline";
import type { LanguageCode } from "./i18n/registry";

/** How the player-profile overlay presents itself when a profile page opens:
 *  full sidebar, a compact mini-chip that expands on click, or nothing at all
 *  (the page stays untouched until an explicit open). */
export type ProfileDefaultState = "sidebar" | "chip" | "hidden";

/** Which heatmap side the profile overlay highlights first. "both" renders the
 *  CT and T layers together on one canvas. */
export type ProfileDefaultSide = "ct" | "t" | "both";

export interface ExtensionSettings {
  /** Master kill-switch. When false the extension is fully off: no UI on
   *  FACEIT pages and no network requests, the background refuses every
   *  message except the settings/options ones (so the toggle itself keeps
   *  working). Default on. */
  extensionEnabled: boolean;
  /** Backend base URL. Not user-facing: fixed to DEFAULT_BACKEND_URL for
   *  regular installs, overridable via the developer zone in options (only
   *  visible for unpacked builds). */
  backendUrl: string;
  /** Auto-click FACEIT's "Ready/Accept" when a match is found. Default on. */
  autoAcceptMatch: boolean;
  /** Countdown in whole seconds (0-10) shown before the accept is clicked.
   *  0 clicks immediately with no popup (see the AUTO_ACCEPT_DELAY_*
   *  constants). */
  autoAcceptDelaySeconds: number;
  /** «Enable overlay on player profiles»: feature switch of the player-page
   *  overlay. When false the profile content script mounts nothing (no UI, no
   *  fetches), enforced by the shared enabled-gate, live in both directions.
   *  Default on. */
  profileOverlayEnabled: boolean;
  /** «Default state» of the profile overlay (sidebar / chip / hidden).
   *  Consumed at mount time in content/profile/index.ts. Default sidebar. */
  profileDefaultState: ProfileDefaultState;
  /** «Default side» the profile heatmap opens with. Default both. */
  profileDefaultSide: ProfileDefaultSide;
  /** «Auto-show scout in match rooms»: feature switch of the match-room UI
   *  (inline strips + replay panel + scout panel). Same gate semantics as
   *  profileOverlayEnabled. Default on. */
  roomScoutEnabled: boolean;
  /** «Hide FACEIT ads»: hides FACEIT's own "Go premium" upsell banners and ad
   *  slots (the `Ad*` styled-component family) across every faceit.com page.
   *  Same gate semantics as the other feature switches, the site-wide ad-hider
   *  content script injects/removes a CSS block live via the shared
   *  enabled-gate. Default on. */
  hideAdsEnabled: boolean;
  /** "Player stats in the lobby": the recent-matches row in every strip
   *  (matches, win rate, kills, K/D, K/R, ADR, RWS and rating). Read by the
   *  room script when it mounts. Default on. */
  roomStatsEnabled: boolean;
  /** "Have we met?": a chip showing past encounters, together and against, with
   *  the signed-in player, in each opponent's strip. Default on. */
  haveWeMetEnabled: boolean;
  /** "Team ELO": average-ELO badges above each team's roster. Default on. */
  teamEloEnabled: boolean;
  /** "Auto-copy server IP": the connect command reaches the clipboard as soon
   *  as it appears in the match room. Default on. */
  autoCopyIpEnabled: boolean;
  /** "Region flag": the player's country flag before their nickname on the
   *  lobby card. Default on. */
  regionFlagEnabled: boolean;
  /** "Map predictor": the team win-rate overlay on veto cards, pooled over each
   *  player's recent matches. Default on. */
  mapPredictorEnabled: boolean;
  /** "Quick position picker": once a map is chosen, the message saved for it is
   *  sent to team chat automatically, once per match. Default on; with no
   *  messages saved it is a no-op. */
  positionPickerEnabled: boolean;
  /** Picker messages PER MAP: canonical className ("de_mirage") → text.
   *  Normalised in settings.ts through shared/picker-maps (canonical keys,
   *  trimming, a length cap, and empties dropped). */
  positionMapMessages: Record<string, string>;
  /** UI language. Optional on purpose: `undefined` = "auto" (detect from the
   *  browser on every load); an explicit choice persists and overrides
   *  auto-detection. Validated via isLanguageCode before it reaches storage, so
   *  an unknown code never lands. loadSettings leaves it possibly-undefined. */
  language?: LanguageCode;
}

/** A single player inside a match roster (subset of the FACEIT match API). */
export interface FaceitRosterPlayer {
  player_id: string;
  nickname: string;
  avatar?: string;
  /** FACEIT skill level (1-10) when the match API exposes it. */
  level?: number;
}

export interface FaceitMatchFaction {
  faction_id?: string;
  name: string;
  roster: FaceitRosterPlayer[];
}

/** Normalised view of a FACEIT match room (rosters + picked map). */
export interface FaceitMatchInfo {
  match_id: string;
  status?: string;
  competition?: string;
  region?: string;
  best_of?: number;
  faction1: FaceitMatchFaction;
  faction2: FaceitMatchFaction;
  /** Picked map ids in FACEIT form, e.g. ["de_mirage"]. May be empty. */
  maps: string[];
}

export type MessageRequest =
  | { kind: "get_player_id_by_nickname"; nickname: string }
  | { kind: "list_maps" }
  | {
      kind: "get_player_profile";
      player_id: string;
      map_name: string;
      phases?: string[];
      /**
       * Match-room context, when the request originates from a room overlay.
       * Gates the baked demo profiles: they are served only inside the demo
       * match room. Player-page requests carry no match context and always go
       * to the live backend.
       */
      match_id?: string;
    }
  | { kind: "fetch_radar_image"; map_name: string }
  | { kind: "get_match"; match_id: string }
  | { kind: "get_inline_players"; match_id: string }
  | { kind: "get_settings" }
  | { kind: "set_settings"; settings: Partial<ExtensionSettings> }
  | { kind: "ping_backend"; backendUrl?: string }
  | { kind: "open_options" }
  | { kind: "remount_overlay" }
  | { kind: "track"; name: string; props?: Record<string, unknown> }
  | { kind: "get_online" };

export type MessageResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

/**
 * Error string the background answers with when the master kill-switch is off
 * and a message outside the settings surface arrives (see the dispatch guard
 * in src/background/index.ts). Content scripts are torn down while disabled
 * and should not be sending anything, this is defence in depth, not an API.
 */
export const EXTENSION_DISABLED_ERROR = "extension_disabled";

// Result type lookup so callers can write `sendMessage<...>(...)` and stay typed.
export type MessageResultMap = {
  get_player_id_by_nickname: {
    player_id: string;
    nickname: string;
    avatar?: string;
    country?: string;
    level?: number;
    elo?: number;
    verified?: boolean;
  } | null;
  list_maps: PublicMapsListResponse;
  get_player_profile: PlayerMapProfileResponse;
  fetch_radar_image: string; // data URL
  get_match: FaceitMatchInfo | null;
  get_inline_players: InlinePlayer[];
  get_settings: ExtensionSettings;
  set_settings: ExtensionSettings;
  ping_backend: boolean;
  open_options: void;
  remount_overlay: void;
  track: void;
  get_online: { online: number; today: number } | null;
};

/**
 * Error string `sendMessage` resolves with when the extension context behind
 * this content script is dead: the extension was reloaded/updated (or
 * uninstalled) while the script stayed injected in an open FACEIT tab. Every
 * chrome.* call from such an orphaned script throws, the wrapper converts
 * that into this typed result instead of an (uncaught) rejection.
 */
export const CONTEXT_INVALIDATED_ERROR = "extension_context_invalidated";

/**
 * Chrome's exact message for a dead context ("Extension context invalidated.")
 *, matched as a substring; this one means the script is orphaned for good.
 * The other known send failures are transient and do NOT mean orphaning:
 *   "The message port closed before a response was received."
 *   "Could not establish connection. Receiving end does not exist."
 */
const CONTEXT_INVALIDATED_MESSAGE = "Extension context invalidated";

let contextInvalidated = false;
const invalidationCallbacks: Array<() => void> = [];

function runTeardown(cb: () => void): void {
  try {
    cb();
  } catch {
    /* teardown must never throw, the whole point is dying quietly */
  }
}

function fireContextInvalidated(): void {
  if (contextInvalidated) return;
  contextInvalidated = true;
  for (const cb of invalidationCallbacks.splice(0)) runTeardown(cb);
}

/**
 * Register a teardown to run ONCE, the first time the dead context is
 * detected. Content entry points hook their existing destroy paths here so the
 * first failed chrome.* call removes all mounted UI and stops all activity.
 * Registering after the fact runs the callback immediately.
 */
export function onContextInvalidated(cb: () => void): void {
  if (contextInvalidated) {
    runTeardown(cb);
    return;
  }
  invalidationCallbacks.push(cb);
}

/** True once the dead context has been detected (teardown has fired). */
export function isContextInvalidated(): boolean {
  return contextInvalidated;
}

/** Standard liveness probe: `chrome.runtime.id` is unset on an orphaned script. */
function contextIdPresent(): boolean {
  try {
    return typeof chrome !== "undefined" && !!chrome.runtime?.id;
  } catch {
    return false;
  }
}

/**
 * Cheap context probe, safe to call from timers/observers/click handlers.
 * When the context is dead it triggers the one-time invalidation teardown and
 * returns false, the caller must then do nothing (its UI is being removed).
 */
export function ensureContextAlive(): boolean {
  if (contextInvalidated) return false;
  if (!contextIdPresent()) {
    fireContextInvalidated();
    return false;
  }
  return true;
}

/**
 * Classify a caught chrome.* error: returns true, and triggers the one-time
 * invalidation teardown, when it means the extension context died under us.
 * Any other error returns false and stays the caller's problem.
 */
export function handleContextError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (!msg.includes(CONTEXT_INVALIDATED_MESSAGE)) return false;
  fireContextInvalidated();
  return true;
}

/**
 * Send a message to the background. NEVER rejects, fire-and-forget
 * `void sendMessage(...)` call sites must not leave uncaught rejections in the
 * extensions error panel. A dead context resolves with
 * `{ ok: false, error: CONTEXT_INVALIDATED_ERROR }` (and fires the one-time
 * invalidation teardown); any other send failure resolves with its message.
 */
export async function sendMessage<T>(req: MessageRequest): Promise<MessageResponse<T>> {
  if (!ensureContextAlive()) {
    return { ok: false, error: CONTEXT_INVALIDATED_ERROR };
  }
  try {
    // `await` folds BOTH failure styles, the synchronous throw of an orphaned
    // binding and a rejected promise, into the catch below.
    return await chrome.runtime.sendMessage(req);
  } catch (e) {
    if (handleContextError(e) || !ensureContextAlive()) {
      return { ok: false, error: CONTEXT_INVALIDATED_ERROR };
    }
    // Transient messaging failure (port closed / no receiving end), resolve
    // with the typed error so callers take their existing `!res.ok` branch.
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

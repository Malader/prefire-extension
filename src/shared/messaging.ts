import type { PlayerMapProfileResponse, PublicMapsListResponse } from "./api-types";
import type { SteamFaceitStats } from "./steam-stats";
import type { HwmMatchRef } from "../content/room/have-we-met-ui";
import type { ServerPingResult } from "./server-ping";
import type { LanguageCode } from "./i18n/registry";

export type ProfileDefaultState = "sidebar" | "chip" | "hidden";

export type ProfileDefaultSide = "ct" | "t" | "both";

export type SteamHoursResult =
  | { status: "ok"; hours: number }
  | { status: "rate_limited"; retryAt: number }
  | { status: "unavailable" | "error" };

export interface SteamFaceitPlayer {
  nickname: string;
  level: number;
  elo: number | null;
  region?: string;
}

export interface ExtensionSettings {
  extensionEnabled: boolean;
  autoAcceptMatch: boolean;
  autoAcceptDelaySeconds: number;
  profileOverlayEnabled: boolean;
  profileDefaultState: ProfileDefaultState;
  profileDefaultSide: ProfileDefaultSide;
  seasonPeakEnabled: boolean;
  roomScoutEnabled: boolean;
  hideAdsEnabled: boolean;
  classicLevelsEnabled: boolean;
  notificationMatchLinkEnabled: boolean;
  roomStatsEnabled: boolean;
  haveWeMetEnabled: boolean;
  teamEloEnabled: boolean;
  autoCopyIpEnabled: boolean;
  regionFlagEnabled: boolean;
  recentFormEnabled: boolean;
  accountAgeEnabled: boolean;
  steamHoursEnabled: boolean;
  steamWidgetEnabled: boolean;
  mapPredictorEnabled: boolean;
  serverPingEnabled: boolean;
  positionPickerEnabled: boolean;
  positionMapMessages: Record<string, string>;
  language?: LanguageCode;
}

export interface FaceitRosterPlayer {
  player_id: string;
  nickname: string;
  avatar?: string;
  level?: number;
}

export interface FaceitMatchFaction {
  faction_id?: string;
  name: string;
  roster: FaceitRosterPlayer[];
}

export interface FaceitMatchInfo {
  match_id: string;
  status?: string;
  competition?: string;
  region?: string;
  best_of?: number;
  faction1: FaceitMatchFaction;
  faction2: FaceitMatchFaction;
  maps: string[];
}

export type EncounterRequest = {
  kind: "lobby_encounters";
  viewer: string;
  other: string;
  claim?: string;
  matches?: HwmMatchRef[];
};

// Only the tab holding the claim should fetch this pair's history.
export type EncounterReply = { matches: HwmMatchRef[] } | { claim: string } | { busy: true } | null;

export type MessageRequest =
  | EncounterRequest
  | { kind: "list_maps" }
  | { kind: "get_player_profile"; map_name: string }
  | { kind: "fetch_radar_image"; map_name: string }
  | { kind: "get_steam_hours"; steamId64: string; source: "decapi" | "steam" }
  | { kind: "get_allowed_steam_hours"; steamId64: string }
  | { kind: "get_steam_faceit_player"; steamId64: string }
  | { kind: "get_steam_faceit_stats"; steamId64: string }
  | { kind: "get_settings" }
  | { kind: "set_settings"; settings: Partial<ExtensionSettings> }
  | { kind: "open_options" }
  | { kind: "remount_overlay" }
  | { kind: "measure_ping"; location?: string | null; server?: { ip: string; port: number } | null };

export type MessageResponse<T> = { ok: true; data: T } | { ok: false; error: string };

export const EXTENSION_DISABLED_ERROR = "extension_disabled";

type MessageResultMap = {
  list_maps: PublicMapsListResponse;
  get_player_profile: PlayerMapProfileResponse;
  fetch_radar_image: string;
  lobby_encounters: EncounterReply;
  get_steam_hours: SteamHoursResult;
  get_allowed_steam_hours: SteamHoursResult | null;
  get_steam_faceit_player: SteamFaceitPlayer | null;
  get_steam_faceit_stats: SteamFaceitStats | null;
  get_settings: ExtensionSettings;
  set_settings: ExtensionSettings;
  open_options: void;
  remount_overlay: void;
  measure_ping: ServerPingResult | null;
};
export const CONTEXT_INVALIDATED_ERROR = "extension_context_invalidated";
const CONTEXT_INVALIDATED_MESSAGE = "Extension context invalidated";
let contextInvalidated = false;
const invalidationCallbacks: Array<() => void> = [];

function runTeardown(cb: () => void): void {
  try {
    cb();
  } catch {}
}

// After an extension update, an old content script may outlive its runtime.
// Tear down each observer once, even if several requests fail at the same time.
function fireContextInvalidated(): void {
  if (contextInvalidated) return;
  contextInvalidated = true;
  for (const cb of invalidationCallbacks.splice(0)) runTeardown(cb);
}

export function onContextInvalidated(cb: () => void): void {
  if (contextInvalidated) {
    runTeardown(cb);
    return;
  }
  invalidationCallbacks.push(cb);
}

export function isContextInvalidated(): boolean {
  return contextInvalidated;
}

function contextIdPresent(): boolean {
  try {
    return typeof chrome !== "undefined" && !!chrome.runtime?.id;
  } catch {
    return false;
  }
}

export function ensureContextAlive(): boolean {
  if (contextInvalidated) return false;
  if (!contextIdPresent()) {
    fireContextInvalidated();
    return false;
  }
  return true;
}

export function handleContextError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (!msg.includes(CONTEXT_INVALIDATED_MESSAGE)) return false;
  fireContextInvalidated();
  return true;
}

export async function sendMessage<T extends MessageRequest>(
  req: T,
): Promise<MessageResponse<MessageResultMap[T["kind"]]>> {
  if (!ensureContextAlive()) {
    return { ok: false, error: CONTEXT_INVALIDATED_ERROR };
  }
  try {
    return await chrome.runtime.sendMessage(req);
  } catch (e) {
    if (handleContextError(e) || !ensureContextAlive()) {
      return { ok: false, error: CONTEXT_INVALIDATED_ERROR };
    }
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

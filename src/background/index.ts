import {
  fetchRadarImage,
  getMatch,
  getPlayerProfile,
  listMaps,
  pingBackend,
  resolvePlayerByNickname,
} from "./backend-api";
import { readOpeningAggression } from "../shared/profile-read";
import { readProfilePresentation } from "../shared/profile-status";
import { resolveBackendMapName } from "../shared/constants";
import {
  loadSettings,
  runLegacySettingsMigrations,
  saveSettings,
} from "./settings";
import { EXTENSION_DISABLED_ERROR } from "../shared/messaging";
import type { MessageRequest, FaceitMatchInfo } from "../shared/messaging";
import type { PublicMapsListResponse } from "../shared/api-types";
import type { InlinePlayer } from "../content/room/room-inline";
import { TelemetryClient } from "../shared/telemetry";
import { initSentry } from "../shared/sentry";
import { TELEMETRY_BASE_URL, HEARTBEAT_INTERVAL_MIN, TELEMETRY_FLUSH_INTERVAL_MIN } from "../shared/constants";

const telemetry = new TelemetryClient({
  baseUrl: TELEMETRY_BASE_URL,
  extVersion: chrome.runtime.getManifest().version,
  // The master switch silences telemetry: while the extension is disabled, no
  // event, heartbeat or flush may leave the machine. There is no separate
  // telemetry toggle.
  isEnabled: async () => (await loadSettings()).extensionEnabled,
});

void initSentry("background");
void telemetry.trackEvent("sw_started");
void runLegacySettingsMigrations();

/**
 * Full current map pool shown as tabs. The backend only lists maps it has
 * profiles for; the rest stay visible as disabled "coming later" tabs, so the
 * real list is merged over this pool.
 */
const MAP_POOL = [
  "Ancient",
  "Anubis",
  "Dust2",
  "Inferno",
  "Mirage",
  "Nuke",
  "Overpass",
] as const;

function mergeMapPool(real: PublicMapsListResponse): PublicMapsListResponse {
  const byName = new Map(real.maps.map((m) => [m.name.toLowerCase(), m]));
  const maps = MAP_POOL.map(
    (name) => byName.get(name.toLowerCase()) ?? { name, has_radar: false },
  );
  for (const m of real.maps) {
    if (!MAP_POOL.some((p) => p.toLowerCase() === m.name.toLowerCase())) {
      maps.push(m);
    }
  }
  return { maps };
}

/**
 * Resolve which map's profiles the scout strip should query. During and after a
 * match the room has a single picked map; while the teams are still voting we
 * fall back to the map the beta covers.
 */
function scoutMapFor(match: FaceitMatchInfo | null): string {
  const picked = match?.maps?.length === 1 ? match.maps[0] : null;
  return picked ?? "mirage";
}

/** Scout profiles are fetched in batches of this size (see buildInlinePlayers). */
const SCOUT_CHUNK_SIZE = 4;

/**
 * Assemble the inline roster strips for a match: resolve the rosters through
 * the backend's FACEIT proxy, then pull each player's scout profile.
 */
async function buildInlinePlayers(
  matchId: string,
  backendUrl: string,
): Promise<InlinePlayer[]> {
  const match: FaceitMatchInfo | null = await getMatch(backendUrl, matchId);
  if (!match) return [];
  // The backend serves profiles under display names ("Mirage"), not raw FACEIT
  // ids ("de_mirage"), so resolve the picked id against the backend map list,
  // mirrors the room-overlay path (resolveBackendMapName over listMaps).
  let scoutMap = scoutMapFor(match);
  try {
    const picked = match.maps?.length === 1 ? match.maps[0] : null;
    if (picked) {
      const names = (await listMaps(backendUrl)).maps.map((m) => m.name);
      scoutMap = resolveBackendMapName(picked, names) ?? scoutMap;
    }
  } catch {
    /* backend down / no list, fall back to the voting default ("mirage") */
  }
  const entries: Array<{ faction: "faction1" | "faction2"; player: { player_id: string; nickname: string; level?: number; avatar?: string } }> = [
    ...match.faction1.roster.map((player) => ({ faction: "faction1" as const, player })),
    ...match.faction2.roster.map((player) => ({ faction: "faction2" as const, player })),
  ];
  // FACEIT lifetime stats (K/D, win rate, recent form) are deliberately NOT
  // fetched here: the room card already shows them and the inline strip never
  // renders them. Only the scout profile is requested.
  const fetchScout = async (playerId: string): Promise<InlinePlayer["scout"] | null> => {
    try {
      const profile = await getPlayerProfile(backendUrl, playerId, scoutMap, undefined, false);
      const agg = readOpeningAggression(profile.aggression_profile);
      const pres = readProfilePresentation(profile);
      return {
        agg,
        hasData: agg != null,
        matches: profile.matches_used ?? null,
        // Read-time status lets the strip distinguish "still being built" from
        // "genuinely empty".
        status: pres.status,
        pending: pres.pending,
      };
    } catch {
      return null; // missing profile or unreachable backend; shown as "no data"
    }
  };
  // Fetched in batches rather than as one burst: ten-plus profiles of 40-90 KB
  // each share a single HTTP/2 connection, and on a slow link the tail of that
  // burst does not finish inside the request timeout. Failures get one retry.
  const scouts = new Map<string, InlinePlayer["scout"] | null>();
  const runChunked = async (ids: string[]): Promise<void> => {
    for (let i = 0; i < ids.length; i += SCOUT_CHUNK_SIZE) {
      await Promise.all(
        ids.slice(i, i + SCOUT_CHUNK_SIZE).map(async (id) => {
          scouts.set(id, await fetchScout(id));
        }),
      );
    }
  };
  await runChunked(entries.map((e) => e.player.player_id));
  const failedIds = entries
    .map((e) => e.player.player_id)
    .filter((id) => scouts.get(id) === null);
  if (failedIds.length > 0) {
    await runChunked(failedIds);
    const still = failedIds.filter((id) => scouts.get(id) === null).length;
    console.info(
      `[Prefire scout] profiles: ${entries.length - still}/${entries.length} ok` +
        (still > 0 ? `, ${still} failed after retry` : " (retry recovered the rest)"),
    );
  }
  return entries.map(({ faction, player }) => ({
    player_id: player.player_id,
    nickname: player.nickname,
    faction,
    level: player.level ?? null,
    avatar: player.avatar ?? null,
    scout: scouts.get(player.player_id) ?? { agg: null, hasData: false },
  } satisfies InlinePlayer));
}

/**
 * Message kinds the router serves even while the master kill-switch is off.
 * Exactly the settings surface (so the options page / toolbar popup can show
 * the current state and flip the switch back on) plus the two background
 * no-ops. Everything else, every kind that can reach the network, is
 * refused with EXTENSION_DISABLED_ERROR before its handler runs.
 */
const SERVED_WHILE_DISABLED = new Set<MessageRequest["kind"]>([
  "get_settings",
  "set_settings",
  "open_options",
  "remount_overlay",
]);

async function dispatch(req: MessageRequest): Promise<unknown> {
  if (!SERVED_WHILE_DISABLED.has(req.kind)) {
    const { extensionEnabled } = await loadSettings();
    if (!extensionEnabled) throw new Error(EXTENSION_DISABLED_ERROR);
  }
  switch (req.kind) {
    case "get_settings":
      return loadSettings();
    case "set_settings":
      return saveSettings(req.settings);
    case "ping_backend": {
      // Probe an explicitly-supplied URL (Options "Test" button) without
      // persisting it; otherwise fall back to the stored backend URL.
      const url = req.backendUrl?.trim() || (await loadSettings()).backendUrl;
      return pingBackend(url);
    }
    case "open_options":
      await chrome.runtime.openOptionsPage();
      return undefined;
    case "get_player_id_by_nickname": {
      const { backendUrl } = await loadSettings();
      return resolvePlayerByNickname(backendUrl, req.nickname);
    }
    case "list_maps": {
      // Backend list merged over the static pool, so maps without profiles yet
      // still render as disabled tabs. An unreachable backend leaves the whole
      // pool disabled rather than blanking the selector.
      const { backendUrl } = await loadSettings();
      try {
        return mergeMapPool(await listMaps(backendUrl));
      } catch {
        return mergeMapPool({ maps: [] });
      }
    }
    case "get_player_profile": {
      const { backendUrl } = await loadSettings();
      return getPlayerProfile(
        backendUrl,
        req.player_id,
        req.map_name,
        req.phases,
      );
    }
    case "fetch_radar_image": {
      const { backendUrl } = await loadSettings();
      return fetchRadarImage(backendUrl, req.map_name);
    }
    case "get_match": {
      const { backendUrl } = await loadSettings();
      return getMatch(backendUrl, req.match_id);
    }
    case "get_inline_players": {
      const { backendUrl } = await loadSettings();
      return buildInlinePlayers(req.match_id, backendUrl);
    }
    case "remount_overlay":
      // Content-script-only message; if it ever reaches background, treat as no-op.
      return undefined;
    case "track": {
      await telemetry.trackEvent(req.name, req.props ?? {});
      return undefined;
    }
    case "get_online":
      return telemetry.fetchOnline();
    default: {
      const _exhaustive: never = req;
      throw new Error(`Unknown message kind: ${JSON.stringify(_exhaustive)}`);
    }
  }
}

chrome.runtime.onMessage.addListener((req: MessageRequest, _sender, sendResponse) => {
  (async () => {
    try {
      const data = await dispatch(req);
      sendResponse({ ok: true, data });
    } catch (e) {
      sendResponse({
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  })();
  return true; // keep channel open for async sendResponse
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") void telemetry.trackEvent("installed");
  else if (details.reason === "update") {
    void telemetry.trackEvent("updated", {
      to: chrome.runtime.getManifest().version,
      from: details.previousVersion ?? null,
    });
  }
});

chrome.alarms.create("prefire.flush", { periodInMinutes: TELEMETRY_FLUSH_INTERVAL_MIN });
chrome.alarms.create("prefire.heartbeat", { periodInMinutes: HEARTBEAT_INTERVAL_MIN });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "prefire.flush") void telemetry.flush();
  else if (alarm.name === "prefire.heartbeat") void telemetry.heartbeat();
});

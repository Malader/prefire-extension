import { parseMatchIdFromUrl, RoomNavigationWatcher } from "./room-detector";
import {
  mountRoomInlineLayer,
  rosterCellForPlayer,
  type RoomEnrich,
  type RoomInlineLayerHandle,
} from "./room-inline-layer";
import { mountRoomReplayPanel, type RoomReplayPanel } from "./room-replay-panel";
import { scrapeRoomRoster } from "./roster-scrape";
import { fetchMatchTeamElo } from "./faceit-internal-api";
import { applyTeamEloBadges, clearTeamEloBadges } from "./team-elo-badge";
import { mountConnectCopy, type ConnectCopyHandle } from "./connect-copy";
import { mountPositionPicker, setPickerState, type PositionPickerHandle } from "./position-picker";
import { mountMapPredictor, type MapPredictorHandle } from "./map-predictor";
import { mountServerPingBadge, type ServerPingHandle } from "./server-ping-badge";
import { normalizePositionMapMessages } from "../../shared/picker-maps";
import { roomRoot } from "./faceit-selectors";
import { gateContentScript, type EnabledGate, type EnabledGateHooks } from "../shared/enabled-gate";
import { gateLanguage } from "../shared/language-gate";
import { SETTINGS_STORAGE_KEY } from "../../shared/constants";
import type { ExtensionSettings } from "../../shared/messaging";
import { t } from "../../shared/i18n";
import type { InlinePlayer } from "./room-inline";

let inlineLayer: RoomInlineLayerHandle | null = null;
let replayPanel: RoomReplayPanel | null = null;
let connectCopy: ConnectCopyHandle | null = null;
let positionPicker: PositionPickerHandle | null = null;
let overviewRoomId: string | null = null;
let mapPredictor: MapPredictorHandle | null = null;
let serverPing: ServerPingHandle | null = null;

interface TeamEloHandle {
  destroy(): void;
}
let teamElo: TeamEloHandle | null = null;
let teamEloRoomId: string | null = null;
let teamRosterSnapshot: InlinePlayer[] = [];
const FEATURE_DEFAULTS = {
  roomStatsEnabled: true,
  steamHoursEnabled: true,
  haveWeMetEnabled: true,
  teamEloEnabled: true,
  autoCopyIpEnabled: true,
  regionFlagEnabled: true,
  recentFormEnabled: true,
  accountAgeEnabled: true,
  seasonPeakEnabled: true,
  mapPredictorEnabled: true,
  serverPingEnabled: true,
  positionPickerEnabled: true,
  positionMapMessages: {} as Record<string, string>,
};

type RoomFeatures = typeof FEATURE_DEFAULTS;
let features: RoomFeatures = { ...FEATURE_DEFAULTS };

function enrichmentSettings(): RoomEnrich {
  return {
    stats: features.roomStatsEnabled,
    steamHours: features.steamHoursEnabled,
    encounters: features.haveWeMetEnabled,
    flags: features.regionFlagEnabled,
    form: features.recentFormEnabled,
    accountAge: features.accountAgeEnabled,
    seasonPeak: features.seasonPeakEnabled,
  };
}

function parseRoomFeatures(raw: Partial<ExtensionSettings> | null | undefined): RoomFeatures {
  return {
    roomStatsEnabled: raw?.roomStatsEnabled ?? true,
    steamHoursEnabled: raw?.steamHoursEnabled ?? true,
    haveWeMetEnabled: raw?.haveWeMetEnabled ?? true,
    teamEloEnabled: raw?.teamEloEnabled ?? true,
    autoCopyIpEnabled: raw?.autoCopyIpEnabled ?? true,
    regionFlagEnabled: raw?.regionFlagEnabled ?? true,
    recentFormEnabled: raw?.recentFormEnabled ?? true,
    accountAgeEnabled: raw?.accountAgeEnabled ?? true,
    seasonPeakEnabled: raw?.seasonPeakEnabled ?? true,
    mapPredictorEnabled: raw?.mapPredictorEnabled ?? true,
    serverPingEnabled: raw?.serverPingEnabled ?? true,
    positionPickerEnabled: raw?.positionPickerEnabled ?? true,
    positionMapMessages: normalizePositionMapMessages(raw?.positionMapMessages),
  };
}

try {
  let sawLiveChange = false;
  void chrome.storage.local
    .get(SETTINGS_STORAGE_KEY)
    .then((stored) => {
      if (sawLiveChange) return;
      features = parseRoomFeatures((stored?.[SETTINGS_STORAGE_KEY] ?? {}) as Partial<ExtensionSettings>);
    })
    .catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[SETTINGS_STORAGE_KEY]) return;
    sawLiveChange = true;
    const settings = changes[SETTINGS_STORAGE_KEY].newValue as Partial<ExtensionSettings> | undefined;
    features = parseRoomFeatures(settings);
    if (
      !gate?.isRunning() ||
      settings?.extensionEnabled === false ||
      settings?.roomScoutEnabled === false
    ) {
      return;
    }
    syncTeamElo(parseMatchIdFromUrl(window.location.href));
    syncOverviewFeatures();
    inlineLayer?.setEnrich(enrichmentSettings());
  });
} catch {}

function teardownInline(): void {
  inlineLayer?.destroy();
  inlineLayer = null;
  replayPanel?.destroy();
  replayPanel = null;
  overviewRoomId = null;
  syncOverviewFeatures();
  setPickerState(null);
  teamRosterSnapshot = [];
}

function syncOverviewFeatures(): void {
  if (overviewRoomId && features.autoCopyIpEnabled) {
    connectCopy ??= mountConnectCopy({
      toastTitle: t("room.connectToastTitle"),
      toastSub: t("room.connectToastSub"),
    });
  } else {
    connectCopy?.destroy();
    connectCopy = null;
  }
  if (overviewRoomId && features.mapPredictorEnabled) {
    mapPredictor ??= mountMapPredictor(
      overviewRoomId,
      () => features.roomStatsEnabled && features.seasonPeakEnabled,
    );
  } else {
    mapPredictor?.destroy();
    mapPredictor = null;
  }
  syncPositionPicker();
  syncServerPing();
}

function syncPositionPicker(): void {
  if (!overviewRoomId || !features.positionPickerEnabled) {
    positionPicker?.destroy();
    positionPicker = null;
    if (overviewRoomId) setPickerState("off");
    return;
  }
  if (positionPicker) return;
  positionPicker = mountPositionPicker({
    matchId: overviewRoomId,
    messages: () => features.positionMapMessages,
  });
}

function syncServerPing(): void {
  if (inlineLayer && features.serverPingEnabled) {
    serverPing ??= mountServerPingBadge();
  } else {
    serverPing?.destroy();
    serverPing = null;
  }
}

const TEAM_ELO_SCAN_MS = 3000;

function headerTeamNameEl(name: string | null | undefined): HTMLElement | null {
  const target = (name ?? "").trim().toLowerCase();
  if (!target) return null;
  for (const el of Array.from(roomRoot().querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,span,div,p"))) {
    if (el.childElementCount !== 0) continue;
    if ((el.textContent ?? "").trim().toLowerCase() !== target) continue;
    if (
      el.closest(
        '[class*="Chat"],[data-prefire-inline],[data-prefire-inline-stats],[data-prefire-replay-panel],[data-prefire-team-elo],[data-prefire-position-picker]',
      )
    ) {
      continue;
    }
    return el;
  }
  return null;
}

function startTeamElo(matchId: string): TeamEloHandle {
  let destroyed = false;
  let observer: MutationObserver | null = null;
  let intervalId = 0;
  let rafHandle: number | null = null;
  void fetchMatchTeamElo(matchId).then((elo) => {
    if (destroyed || !elo) return;
    const summaries = { faction1: elo.faction1, faction2: elo.faction2 };
    const resolveNames = (): {
      name1: HTMLElement | null;
      name2: HTMLElement | null;
    } => ({
      name1: headerTeamNameEl(elo.faction1?.name),
      name2: headerTeamNameEl(elo.faction2?.name),
    });

    const fallbackRow = (faction: "faction1" | "faction2"): HTMLElement | null =>
      teamRosterSnapshot
        .filter((p) => p.faction === faction)
        .map((p) => rosterCellForPlayer(p))
        .find((r): r is HTMLElement => r !== null) ?? null;

    const check = (): void => {
      if (destroyed) return;
      if (parseMatchIdFromUrl(window.location.href) !== matchId) {
        clearTeamEloBadges();
        return;
      }
      applyTeamEloBadges({ summaries, resolveNames, fallbackRow });
    };

    const scheduleCheck = (): void => {
      if (destroyed || rafHandle !== null) return;
      rafHandle = window.requestAnimationFrame(() => {
        rafHandle = null;
        check();
      });
    };
    observer = new MutationObserver(scheduleCheck);
    observer.observe(document.body ?? document.documentElement, {
      childList: true,
      subtree: true,
    });
    intervalId = window.setInterval(check, TEAM_ELO_SCAN_MS);
    check();
  });
  return {
    destroy(): void {
      destroyed = true;
      observer?.disconnect();
      observer = null;
      window.clearInterval(intervalId);
      if (rafHandle !== null) window.cancelAnimationFrame(rafHandle);
      clearTeamEloBadges();
    },
  };
}

function stopTeamElo(): void {
  teamElo?.destroy();
  teamElo = null;
  teamEloRoomId = null;
}

function syncTeamElo(roomId: string | null): void {
  if (!roomId || !features.teamEloEnabled) return stopTeamElo();
  if (roomId !== teamEloRoomId) {
    stopTeamElo();
    teamElo = startTeamElo(roomId);
    teamEloRoomId = roomId;
  }
}

function onMatch(matchId: string | null): void {
  teardownInline();
  // Navigating to the scoreboard closes the overview but keeps the same room.
  syncTeamElo(matchId ?? parseMatchIdFromUrl(window.location.href));
  if (!matchId) return;
  mountRoomFor(matchId);
}

function mountRoomFor(matchId: string): void {
  const panel = mountRoomReplayPanel();
  replayPanel = panel;
  inlineLayer = mountRoomInlineLayer(matchId, {
    // A previous room can finish loading after the user has opened another one.
    onMatch: (match) => {
      if (panel !== replayPanel) return;
      panel.setRoomMap(match.maps?.length === 1 ? match.maps[0] : null);
      panel.setTeamNames({
        faction1: match.faction1?.name ?? null,
        faction2: match.faction2?.name ?? null,
      });
    },
    onMap: (player) => {
      if (panel === replayPanel) panel.showPlayer(player.nickname, { playerId: player.player_id });
    },
    enrich: enrichmentSettings(),
    onPlayers: (players) => {
      if (panel !== replayPanel) return;
      const visibleRoster = scrapeRoomRoster(players.map((player) => player.nickname));
      panel.setRoster(
        players.map((player) => {
          const visible = visibleRoster.get(player.nickname.trim().toLowerCase());
          return {
            player_id: player.player_id,
            nickname: player.nickname,
            faction: player.faction,
            level: player.level ?? visible?.level ?? null,
            avatar: visible?.avatar ?? player.avatar ?? null,
          };
        }),
      );
      teamRosterSnapshot = players;
    },
  });
  overviewRoomId = matchId;
  syncOverviewFeatures();
}

const watcher = new RoomNavigationWatcher(onMatch, syncTeamElo);
const hooks: EnabledGateHooks = {
  start(): void {
    watcher.start();
  },
  stop(): void {
    watcher.stop();
    teardownInline();
    stopTeamElo();
  },
};

let gate: EnabledGate | null = null;
gateLanguage(() => {
  if (gate?.isRunning()) {
    hooks.stop();
    hooks.start();
  }
});
gate = gateContentScript(hooks, { featureKey: "roomScoutEnabled" });
chrome.runtime.onMessage.addListener((req, _sender, sendResponse) => {
  if (req?.kind === "steam_access_granted") {
    inlineLayer?.onSteamAccessGranted();
    sendResponse({ ok: true });
    return false;
  }
  return undefined;
});

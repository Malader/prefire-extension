import {
  parseMatchIdFromUrl,
  parseOverviewMatchIdFromUrl,
  RoomNavigationWatcher,
} from "./room-detector";
import { mountRoomOverlay } from "./room-overlay";
import {
  mountRoomInlineLayer,
  rosterCellForPlayer,
  type RoomInlineLayerHandle,
} from "./room-inline-layer";
import { mountRoomReplayPanel, type RoomReplayPanel } from "./room-replay-panel";
import { scrapeRoomRoster } from "./roster-scrape";
import { auditFaceitRoom, formatAudit } from "./faceit-audit";
import { fetchMatchTeamElo } from "./faceit-internal-api";
import { applyTeamEloBadges, clearTeamEloBadges } from "./team-elo-badge";
import { mountConnectCopy, type ConnectCopyHandle } from "./connect-copy";
import { mountPositionPicker, type PositionPickerHandle } from "./position-picker";
import { mountMapPredictor, type MapPredictorHandle } from "./map-predictor";
import { normalizePositionMapMessages } from "../../shared/picker-maps";
import { gateContentScript, type EnabledGate, type EnabledGateHooks } from "../shared/enabled-gate";
import { gateLanguage } from "../shared/language-gate";
import { SETTINGS_STORAGE_KEY } from "../../shared/constants";
import type { ExtensionSettings } from "../../shared/messaging";
import { t } from "../../shared/i18n";
import type { OverlayShell } from "../shared/overlay-shell";
import type { InlinePlayer } from "./room-inline";

let currentShell: OverlayShell | null = null;
let inlineLayer: RoomInlineLayerHandle | null = null;
let replayPanel: RoomReplayPanel | null = null;
let connectCopy: ConnectCopyHandle | null = null;
let positionPicker: PositionPickerHandle | null = null;
let mapPredictor: MapPredictorHandle | null = null;
let mountToken = 0;

/** The average-ELO badges live SEPARATELY from the rest of the room UI: one
 *  room means one handle across both the overview and the scoreboard page, so
 *  navigating between them does not tear them down. */
interface TeamEloHandle {
  destroy(): void;
}
let teamElo: TeamEloHandle | null = null;
let teamEloRoomId: string | null = null;
/** The room's last known roster, used as a fallback anchor for the badge above
 *  the roster when the header carries no team names. Empty on the scoreboard. */
let teamRosterSnapshot: InlinePlayer[] = [];

/** Per-feature room toggles. Kept as module state so onMatch() stays fully
 *  SYNCHRONOUS (an async settings read in the mount path would race SPA
 *  navigation and the gate teardown). Missing keys read as on, same
 *  defaults-on fallback policy as auto-accept. */
const FEATURE_DEFAULTS = {
  roomStatsEnabled: true,
  haveWeMetEnabled: true,
  teamEloEnabled: true,
  autoCopyIpEnabled: true,
  regionFlagEnabled: true,
  mapPredictorEnabled: true,
  positionPickerEnabled: true,
  positionMapMessages: {} as Record<string, string>,
};
type RoomFeatures = typeof FEATURE_DEFAULTS;

let features: RoomFeatures = { ...FEATURE_DEFAULTS };

function parseRoomFeatures(raw: Partial<ExtensionSettings> | null | undefined): RoomFeatures {
  return {
    roomStatsEnabled: raw?.roomStatsEnabled ?? true,
    haveWeMetEnabled: raw?.haveWeMetEnabled ?? true,
    teamEloEnabled: raw?.teamEloEnabled ?? true,
    autoCopyIpEnabled: raw?.autoCopyIpEnabled ?? true,
    regionFlagEnabled: raw?.regionFlagEnabled ?? true,
    mapPredictorEnabled: raw?.mapPredictorEnabled ?? true,
    positionPickerEnabled: raw?.positionPickerEnabled ?? true,
    positionMapMessages: normalizePositionMapMessages(raw?.positionMapMessages),
  };
}

// Non-blocking initial read + live refresh (storage reads resolve FIFO, so
// this lands before the enabled gate starts the first mount). A change applies
// to the NEXT room mount; the gate handles the master/room switches live.
try {
  void chrome.storage.local
    .get(SETTINGS_STORAGE_KEY)
    .then((stored) => {
      features = parseRoomFeatures(
        (stored?.[SETTINGS_STORAGE_KEY] ?? {}) as Partial<ExtensionSettings>,
      );
    })
    .catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[SETTINGS_STORAGE_KEY]) return;
    features = parseRoomFeatures(
      (changes[SETTINGS_STORAGE_KEY].newValue ?? {}) as Partial<ExtensionSettings>,
    );
  });
} catch {
  /* no storage available in this context, the defaults stay on */
}

function openPanel(matchId: string, playerId?: string): void {
  if (currentShell) {
    currentShell.destroy();
    currentShell = null;
  }
  const myToken = ++mountToken;
  void mountRoomOverlay(matchId, { onClose: closePanel }, playerId, scrapeRoomRoster).then((shell) => {
    if (myToken !== mountToken) {
      shell.destroy();
      return;
    }
    currentShell = shell;
  });
}

function closePanel(): void {
  if (currentShell) {
    currentShell.destroy();
    currentShell = null;
  }
  mountToken++;
}

function teardownInline(): void {
  inlineLayer?.destroy();
  inlineLayer = null;
  replayPanel?.destroy();
  replayPanel = null;
  connectCopy?.destroy();
  connectCopy = null;
  positionPicker?.destroy();
  positionPicker = null;
  mapPredictor?.destroy();
  mapPredictor = null;
  teamRosterSnapshot = [];
}

const TEAM_ELO_SCAN_MS = 3000;

/** The header leaf element whose text is EXACTLY the team name, outside chat
 *  and outside the extension's own UI. Null when FACEIT does not show the name
 *  on screen. */
function headerTeamNameEl(name: string | null | undefined): HTMLElement | null {
  const target = (name ?? "").trim().toLowerCase();
  if (!target) return null;
  for (const el of Array.from(
    document.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,span,div,p"),
  )) {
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

/**
 * Average-ELO badges. The values come from a single match/v2 request, which
 * always carries the whole roster's ELO even on the scoreboard page where there
 * is no roster in the DOM; a dedicated watcher then survives FACEIT's
 * re-renders. It gates itself by URL: outside the pages of ITS OWN room the
 * badges are removed and not re-attached, because the navigation watcher only
 * reports overview transitions and does not distinguish sub-pages.
 */
function startTeamElo(matchId: string): TeamEloHandle {
  let destroyed = false;
  let observer: MutationObserver | null = null;
  let intervalId = 0;
  let rafHandle: number | null = null;

  void fetchMatchTeamElo(matchId).then((elo) => {
    if (destroyed || !elo) return;
    const summaries = { faction1: elo.faction1, faction2: elo.faction2 };
    const resolveNames = (): { name1: HTMLElement | null; name2: HTMLElement | null } => ({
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
      // A safety net for intermediate frames. The handle itself must NOT be
      // torn down from here, as there would be nobody left to bring it back
      // (see roomListener in syncTeamElo).
      if (parseMatchIdFromUrl(window.location.href) !== matchId) {
        clearTeamEloBadges();
        return;
      }
      applyTeamEloBadges({ summaries, resolveNames, fallbackRow });
    };
    // Mutations are coalesced into one pass per frame; the interval is a safety
    // net for re-renders that change attributes without any childList mutation.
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

/**
 * Keep the team-ELO badges in step with the current room: the same room
 * (overview or scoreboard) keeps the handle alive, a different room restarts
 * it, and anywhere outside a room stops it.
 *
 * Called from TWO places, and both are needed:
 *   - onMatch, for overview transitions and the first mount when the feature
 *     gate opens;
 *   - the watcher's room listener, for transitions on the PERMISSIVE room id
 *     that onMatch never sees (going from a scoreboard to a profile and back
 *     is three consecutive nulls under strict parsing). Without it the badges
 *     would either leak observers after leaving, or fail to come back on
 *     return.
 * Idempotent: calling it again with the same id is a no-op.
 */
function syncTeamElo(roomId: string | null): void {
  if (!roomId || roomId !== teamEloRoomId) stopTeamElo();
  if (roomId && features.teamEloEnabled && !teamElo) {
    teamElo = startTeamElo(roomId);
    teamEloRoomId = roomId;
  }
}

function onMatch(matchId: string | null): void {
  if (currentShell) {
    currentShell.destroy();
    currentShell = null;
  }
  // Invalidate any in-flight panel mount from the previous page: openPanel's
  // awaits (get_match / list_maps) may still be pending when the SPA navigates
  // away, and currentShell is still null then, without this bump the resolved
  // panel would be adopted onto the wrong page (same pattern as onNickname in
  // ../profile/index.ts).
  mountToken++;
  teardownInline();
  // A null from the watcher means "not the overview", but this may still be a
  // sub-page of the same room, so the id is taken from the URL directly.
  syncTeamElo(matchId ?? parseMatchIdFromUrl(window.location.href));
  if (!matchId) {
    return;
  }
  // Snapshot the toggles for this room's lifetime: a mid-room settings change
  // must not half-apply (it takes effect on the next room).
  mountRoomFor(matchId, features);
}

function mountRoomFor(matchId: string, features: RoomFeatures): void {
  // The inline layer is always visible; the detailed panel opens on demand
  // only, so it never covers the room chat.
  replayPanel = mountRoomReplayPanel();

  inlineLayer = mountRoomInlineLayer(matchId, {
    // A single decided pick (BO1) drives the "map not supported" notice; while
    // voting is still open (0 or several candidates) the panel keeps defaults.
    onMatch: (m) => {
      replayPanel?.setRoomMap(m.maps?.length === 1 ? m.maps[0] : null);
    },
    onDetails: (playerId) => openPanel(matchId, playerId),
    onMap: (p) => replayPanel?.showPlayer(p.nickname, { playerId: p.player_id }),
    enrich: {
      stats: features.roomStatsEnabled,
      encounters: features.haveWeMetEnabled,
      flags: features.regionFlagEnabled,
    },
    onPlayers: (players) => {
      // Avatars: scrape first, API fallback (house rule), the match API keeps
      // a STALE snapshot; players who re-uploaded their avatar get dead CDN
      // URLs (HTTP 400) from it, while the live-room DOM always carries the
      // fresh one. Levels come from the API first (present before the DOM).
      const dom = scrapeRoomRoster(players.map((p) => p.nickname));
      replayPanel?.setRoster(
        players.map((p) => {
          const extra = dom.get(p.nickname.trim().toLowerCase());
          return {
            player_id: p.player_id,
            nickname: p.nickname,
            faction: p.faction,
            level: p.level ?? extra?.level ?? null,
            avatar: extra?.avatar ?? p.avatar ?? null,
          };
        }),
      );
      teamRosterSnapshot = players;
    },
  });

  if (features.autoCopyIpEnabled) {
    connectCopy = mountConnectCopy({
      toastTitle: t("room.connectToastTitle"),
      toastSub: t("room.connectToastSub"),
    });
  }
  if (
    features.positionPickerEnabled &&
    Object.keys(features.positionMapMessages).length > 0
  ) {
    positionPicker = mountPositionPicker({
      matchId,
      messages: features.positionMapMessages,
    });
  }
  if (features.mapPredictorEnabled) {
    mapPredictor = mountMapPredictor(matchId);
  }
}

const watcher = new RoomNavigationWatcher(onMatch, syncTeamElo);

// The master switch plus the "auto-show scout in match rooms" toggle
// (roomScoutEnabled): nothing mounts until both have been read. Turning either
// of them off live removes the panel, the strips and the replay panel and stops
// the watcher; turning them back on starts everything as a normal load would.
// No reload is needed.
const hooks: EnabledGateHooks = {
  start(): void {
    // A single entry point: watcher.start() resets the baseline and reports the
    // current page itself, both on a cold load and when the gate is re-opened.
    // It must NOT be duplicated with an explicit onMatch() call: on a cold room
    // load that mounted the room UI twice, doubling the scout batch to twenty
    // profile requests per refresh. Landing directly on a scoreboard page is
    // served by the watcher's room listener (syncTeamElo), where the room UI is
    // not wanted but the average-ELO badges are.
    watcher.start();
  },
  stop(): void {
    watcher.stop();
    // Deliberately NOT through onMatch(null): its null branch would re-read the
    // room from the URL and immediately re-attach the team-ELO badges, whereas
    // stopping the gate has to remove everything.
    if (currentShell) {
      currentShell.destroy();
      currentShell = null;
    }
    mountToken++;
    teardownInline();
    stopTeamElo();
  },
};

let gate: EnabledGate | null = null;

// Issue the language read FIRST (its chrome.storage.local.get lands before the
// enabled gate's, FIFO) so setLanguage() is applied before the first mount. A
// live language change re-mounts the room UI in the new language by reusing the
// entry point's own teardown+mount hooks.
gateLanguage(() => {
  if (gate?.isRunning()) {
    hooks.stop();
    hooks.start();
  }
});

gate = gateContentScript(hooks, { featureKey: "roomScoutEnabled" });

// Explicit "show on this page" remount hook. Nothing currently sends this
// message, but an explicit remount still has to respect the rule that the room
// UI only appears on a room overview, so the parsing here is as strict as the
// watcher's.
chrome.runtime.onMessage.addListener((req, _sender, sendResponse) => {
  if (req?.kind === "remount_overlay") {
    const matchId = gate?.isRunning() ? parseOverviewMatchIdFromUrl(window.location.href) : null;
    if (matchId) {
      openPanel(matchId);
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false, error: "not a match room overview URL" });
    }
    return true;
  }
  return undefined;
});

// Dev affordance: run `__prefireDomAudit()` in the console on a live room page
// for a red/green readout of whether FACEIT's DOM still matches our selectors
// and scrapers, the same audit the contract test runs against the snapshot.
(window as unknown as { __prefireDomAudit?: () => unknown }).__prefireDomAudit = () => {
  const audit = auditFaceitRoom(document);
  console.log(formatAudit(audit));
  return audit;
};

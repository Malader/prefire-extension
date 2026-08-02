import type {
  GridPayload,
  PlayerMapProfileResponse,
  PublicMapsListResponse,
  RadarTransformPayload,
} from "../../shared/api-types";
import {
  BETA_MAPS,
  resolveBackendMapName,
  SUPPORTED_PHASES,
} from "../../shared/constants";
import { t } from "../../shared/i18n";
import {
  sendMessage,
  type FaceitMatchInfo,
  type FaceitRosterPlayer,
} from "../../shared/messaging";
import { aggMeterHtml, updateAggMeter } from "../../render/agg-meter";
import { levelRingHtml } from "../../render/level-ring";
import { attachSoonTip } from "../shared/soon-tip";
import type { InlinePlayer } from "./room-inline";
import type { RosterScraper } from "./roster-scrape";
import { decodeGrid, type DecodedGrid } from "../../render/grid-decoder";
import { renderHeatmap } from "../../render/heatmap-canvas";
import { renderPlayerInfo, renderTopZones } from "../../render/player-card";
import { loadRadarImage } from "../../render/radar-loader";
import { readOpeningAggression } from "../../shared/profile-read";
import {
  readProfilePresentation,
  profileProgressLine,
  pendingPlaceholderText,
} from "../../shared/profile-status";
import { escapeHtml, escapeAttr, safeAvatarUrl } from "../../shared/sanitize";
import { humanizeError } from "../../shared/humanize-error";
import {
  mountOverlayShell,
  type OverlayShell,
  type OverlayShellConfig,
} from "../shared/overlay-shell";
import {
  buildTeamPatterns,
  sumGrids,
  type ScoutPlayerLike,
  type TeamPattern,
} from "./team-aggregate";
import { track } from "../shared/track";

type Faction = "faction1" | "faction2";
type Side = "ct" | "t";
type PhaseFamily = "opening" | "mid" | "late";
type TeamHeatMode = "faction1" | "faction2" | "both";
type PlayerStatus = "pending" | "loading" | "ok" | "no_data" | "error";

/** Exported for unit tests (team aggregation over player statuses). */
export interface ScoutPlayer {
  player_id: string;
  nickname: string;
  avatar?: string;
  level?: number;
  /** FACEIT ELO, which arrives in a separate get_inline_players call. */
  elo?: number;
  faction: Faction;
  status: PlayerStatus;
  profile: PlayerMapProfileResponse | null;
  error?: string;
}

interface RoomOverlayState {
  shell: OverlayShell;
  matchId: string;
  match: FaceitMatchInfo | null;
  maps: PublicMapsListResponse | null;
  selectedMap: string | null;
  team: Faction;
  selectedPlayerId: string | null;
  phaseFamily: PhaseFamily;
  side: Side;
  teamHeatMode: TeamHeatMode;
  players: ScoutPlayer[];
  /** profile cache keyed by `${player_id}|${map}`. */
  cache: Map<string, PlayerMapProfileResponse | "no_data">;
  destroyed: boolean;
}

export async function mountRoomOverlay(
  matchId: string,
  shellConfig: OverlayShellConfig = {},
  initialPlayerId?: string,
  /** Scraper for the live room: avatars, ELO and levels without API calls. */
  scrapeRoster?: RosterScraper,
): Promise<OverlayShell> {
  const shell = mountOverlayShell({ title: t("room.title"), ...shellConfig });
  const state: RoomOverlayState = {
    shell,
    matchId,
    match: null,
    maps: null,
    selectedMap: null,
    team: "faction2",
    selectedPlayerId: null,
    phaseFamily: "opening",
    side: "ct",
    teamHeatMode: "faction2",
    players: [],
    cache: new Map(),
    destroyed: false,
  };

  const destroyObserver = new MutationObserver(() => {
    if (!document.body.contains(shell.host)) {
      state.destroyed = true;
      destroyObserver.disconnect();
    }
  });
  destroyObserver.observe(document.body, { childList: true, subtree: false });

  shell.setStatus("neutral", t("status.loading"));

  // ─── Resolve the match (rosters + map) ───
  let matchRes;
  try {
    matchRes = await sendMessage<FaceitMatchInfo | null>({
      kind: "get_match",
      match_id: matchId,
    });
  } catch (e) {
    renderError(state, t("room.err.matchLoadTitle"), humanizeError(e));
    shell.setStatus("err", "FACEIT");
    return shell;
  }
  if (state.destroyed) return shell;
  if (!matchRes.ok) {
    renderError(state, t("room.err.matchLoadTitle"), humanizeError(matchRes.error));
    shell.setStatus("err", "FACEIT");
    return shell;
  }
  if (!matchRes.data) {
    renderError(
      state,
      t("room.err.matchNotFoundTitle"),
      t("room.err.matchNotFoundBody"),
    );
    shell.setStatus("err", t("status.noData"));
    return shell;
  }
  state.match = matchRes.data;
  state.players = buildPlayers(matchRes.data);

  // Data the room has already rendered (avatar, ELO, level) is both the
  // freshest and free, so it is reused instead of making extra API calls.
  if (scrapeRoster) {
    try {
      const dom = scrapeRoster(state.players.map((p) => p.nickname));
      for (const p of state.players) {
        const d = dom.get(p.nickname.trim().toLowerCase());
        if (!d) continue;
        if (d.avatar) p.avatar = d.avatar;
        // ELO from the API, when present, is more reliable than a DOM scrape,
        // which could pick up some other three or four digit number. The scrape
        // is used only when the API has no ELO.
        if (d.elo != null && p.elo == null) p.elo = d.elo;
        if (d.level != null) p.level = d.level;
      }
    } catch {
      /* FACEIT's markup changed: stay with the API data */
    }
  }

  if (initialPlayerId) {
    const ip = state.players.find((p) => p.player_id === initialPlayerId);
    if (ip) {
      state.team = ip.faction;
      state.teamHeatMode = ip.faction;
      state.selectedPlayerId = initialPlayerId;
    }
  }

  // ─── Maps list (backend), optional; rosters still render without it ───
  try {
    const maps = await sendMessage<PublicMapsListResponse>({ kind: "list_maps" });
    if (state.destroyed) return shell;
    if (maps.ok) {
      state.maps = maps.data;
    }
  } catch {
    /* backend down, handled below */
  }

  state.selectedMap = pickInitialMap(state);
  state.shell.setStatus(state.maps ? "ok" : "warn", state.maps ? "live" : t("status.noConnection"));

  renderScaffold(state);
  track("room_overlay_shown");
  void loadAllPlayers(state);
  void loadEloAndLevels(state);

  return shell;
}

/**
 * Fetch player ELO and levels, which the match roster does not carry, and update
 * the selected player's card once they arrive. Non-critical on failure.
 */
async function loadEloAndLevels(state: RoomOverlayState): Promise<void> {
  // For a live match this call returns only the level, since FACEIT carries no
  // ELO in either the match roster or the lifetime stats, so only levels are
  // expected from it; ELO comes from the DOM scrape. If levels are already
  // known, no request is needed.
  if (state.players.every((p) => p.level != null)) return;
  try {
    const res = await sendMessage<InlinePlayer[]>({
      kind: "get_inline_players",
      match_id: state.matchId,
    });
    if (state.destroyed || !res.ok) return;
    const byId = new Map(res.data.map((p) => [p.player_id, p]));
    let changed = false;
    for (const p of state.players) {
      const ip = byId.get(p.player_id);
      if (!ip) continue;
      if (ip.elo != null && p.elo !== ip.elo) {
        p.elo = ip.elo;
        changed = true;
      }
      if (ip.level != null && p.level == null) {
        p.level = ip.level;
        changed = true;
      }
    }
    if (changed) renderSelectedPlayer(state);
  } catch {
    /* no data: the card simply stays without ELO */
  }
}

// ─── Data helpers ────────────────────────────────────────

function buildPlayers(match: FaceitMatchInfo): ScoutPlayer[] {
  const fromFaction = (roster: FaceitRosterPlayer[], faction: Faction): ScoutPlayer[] =>
    roster.map((p) => ({
      player_id: p.player_id,
      nickname: p.nickname,
      avatar: p.avatar,
      level: p.level,
      faction,
      status: "pending" as PlayerStatus,
      profile: null,
    }));
  return [
    ...fromFaction(match.faction1.roster, "faction1"),
    ...fromFaction(match.faction2.roster, "faction2"),
  ];
}

function pickInitialMap(state: RoomOverlayState): string | null {
  const names = state.maps?.maps.map((m) => m.name) ?? [];
  // During the beta only maps in BETA_MAPS, and with a radar, are selectable.
  const selectable = new Set(
    state.maps?.maps
      .filter((m) => m.has_radar && BETA_MAPS.has(m.name.toLowerCase()))
      .map((m) => m.name) ?? [],
  );
  // Prefer the match's picked map when it is selectable.
  for (const faceitId of state.match?.maps ?? []) {
    const resolved = resolveBackendMapName(faceitId, names);
    if (resolved && selectable.has(resolved)) return resolved;
  }
  // Else first selectable map.
  return state.maps?.maps.find((m) => selectable.has(m.name))?.name ?? null;
}

function scoutedPlayers(state: Pick<RoomOverlayState, "players" | "team">): ScoutPlayer[] {
  return state.players.filter((p) => p.faction === state.team);
}

function factionName(state: Pick<RoomOverlayState, "match">, faction: Faction): string {
  const f = faction === "faction1" ? state.match?.faction1 : state.match?.faction2;
  return f?.name || (faction === "faction1" ? t("team.team1") : t("team.team2"));
}

function openingAggression(profile: PlayerMapProfileResponse | null): number | null {
  if (!profile) return null;
  return readOpeningAggression(profile.aggression_profile);
}

/** A chip reads as "no data" only for a genuine miss or a read-time `empty`
 *  profile, a still-`building` profile is collecting, not empty. */
function chipHasNoData(p: ScoutPlayer): boolean {
  if (p.status === "no_data" || p.status === "error") return true;
  if (p.status === "ok" && p.profile) {
    return readProfilePresentation(p.profile).status === "empty";
  }
  return false;
}

/**
 * Load (with caching) EVERY player's profile for the selected map, both teams
 * up front, not lazily. The team toggle then only re-renders from cache.
 */
async function loadAllPlayers(state: RoomOverlayState): Promise<void> {
  const map = state.selectedMap;
  const all = state.players;

  if (!map) {
    // No backend / no map, mark everyone no_data and render.
    for (const p of all) p.status = "no_data";
    renderTeamView(state);
    return;
  }

  for (const p of all) {
    const key = `${p.player_id}|${map}`;
    const cached = state.cache.get(key);
    if (cached === "no_data") {
      p.status = "no_data";
      p.profile = null;
    } else if (cached) {
      p.status = "ok";
      p.profile = cached;
    } else {
      p.status = "loading";
      // Do not keep the previous map's profile while a new one loads: the team
      // heatmaps aggregate over it and must not see stale grids.
      p.profile = null;
    }
  }
  renderTeamView(state);

  // Fetch any that aren't cached, in parallel, for both teams at once.
  await Promise.all(
    all.map(async (p) => {
      const key = `${p.player_id}|${map}`;
      if (state.cache.has(key)) return;
      try {
        const res = await sendMessage<PlayerMapProfileResponse>({
          kind: "get_player_profile",
          player_id: p.player_id,
          map_name: map,
          phases: [...SUPPORTED_PHASES],
          // Room context: lets the background serve the baked demo profiles
          // inside the demo match room (and ONLY there).
          match_id: state.matchId,
        });
        if (state.destroyed || state.selectedMap !== map) return;
        if (res.ok) {
          state.cache.set(key, res.data);
          p.profile = res.data;
          p.status = "ok";
        } else if (res.error === "PROFILE_NOT_FOUND") {
          state.cache.set(key, "no_data");
          p.profile = null;
          p.status = "no_data";
        } else {
          p.status = "error";
          p.error = res.error;
        }
      } catch (e) {
        if (state.destroyed) return;
        p.status = "error";
        p.error = formatError(e);
      }
      if (state.destroyed || state.selectedMap !== map) return;
      // updateChip only touches the currently-rendered (selected) team; the
      // other team's chips rebuild from p.status when the user switches.
      updateChip(state, p);
      if (p.player_id === state.selectedPlayerId) renderSelectedPlayer(state);
      renderTeamPatterns(state);
      void renderTeamHeat(state);
    }),
  );

  if (state.destroyed || state.selectedMap !== map) return;
  selectDefaultPlayer(state);
  renderTeamPatterns(state);
  void renderTeamHeat(state);
}

/** Re-render the selected team's view from already-loaded data (no fetch). */
function renderTeamView(state: RoomOverlayState): void {
  renderScoutTeam(state);
  selectDefaultPlayer(state);
  renderTeamPatterns(state);
  void renderTeamHeat(state);
}

// ─── Rendering ───────────────────────────────────────────

function el(html: string): HTMLElement {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
}

function renderScaffold(state: RoomOverlayState): void {
  const body = state.shell.body;
  body.innerHTML = "";

  // Match header
  const sub: string[] = [];
  if (state.match?.competition) sub.push(state.match.competition);
  if (state.match?.best_of) sub.push(`BO${state.match.best_of}`);
  if (state.selectedMap) sub.push(state.selectedMap);
  const head = el(`
    <div class="mr-head">
      <div class="mr-title">${escapeHtml(t("room.matchScout"))}</div>
      <div class="mr-sub">${escapeHtml(sub.join(" · ") || "5v5")}</div>
    </div>
  `);
  body.appendChild(head);

  // Note: both teams' rosters are deliberately NOT duplicated in the panel, as
  // they are already visible in the lobby itself along with the inline
  // indicators. The panel starts straight at the scout section.

  // Scout section
  const scout = el(`<div class="scout-section"></div>`);

  // Team toggle
  const toggle = el(`<div class="scout-team-toggle"></div>`);
  for (const faction of ["faction1", "faction2"] as Faction[]) {
    const b = document.createElement("button");
    b.className = faction === "faction1" ? "you" : "enemy";
    if (state.team === faction) b.classList.add("on");
    b.innerHTML = `<span class="pip"></span>${escapeHtml(factionName(state, faction))}`;
    b.addEventListener("click", () => {
      if (state.team === faction) return;
      state.team = faction;
      state.teamHeatMode = faction;
      state.selectedPlayerId = null;
      refreshTeamToggle(state);
      // Both teams are already loaded, just re-render the selected one.
      renderTeamView(state);
    });
    toggle.appendChild(b);
  }
  scout.appendChild(toggle);

  // Map tabs, when the backend has maps. Beta maps come first; the rest are
  // inactive and explain on hover or focus that they are coming later.
  if (state.maps && state.maps.maps.length > 0) {
    const tabs = el(`<div class="map-tabs"></div>`);
    const sorted = [...state.maps.maps].sort(
      (a, b) =>
        Number(BETA_MAPS.has(b.name.toLowerCase())) -
        Number(BETA_MAPS.has(a.name.toLowerCase())),
    );
    for (const m of sorted) {
      const inBeta = BETA_MAPS.has(m.name.toLowerCase());
      const btn = document.createElement("button");
      btn.className = "map-tab";
      if (!m.has_radar || !inBeta) btn.classList.add("disabled");
      if (!inBeta) {
        btn.classList.add("soon");
        btn.setAttribute("aria-disabled", "true");
        attachSoonTip(btn, state.shell.body, t("maps.soonTip"));
      }
      if (m.name === state.selectedMap) btn.classList.add("active");
      btn.textContent = m.name;
      btn.addEventListener("click", () => {
        if (!inBeta || !m.has_radar || m.name === state.selectedMap) return;
        state.selectedMap = m.name;
        state.selectedPlayerId = null;
        refreshMapTabs(state);
        updateMatchSub(state);
        void loadAllPlayers(state);
      });
      tabs.appendChild(btn);
    }
    scout.appendChild(tabs);
  } else {
    scout.appendChild(
      el(
        `<div class="warn-chip">${escapeHtml(t("room.serviceDownHeatmaps"))}</div>`,
      ),
    );
  }

  // The order follows the eye: team → map → player → the player's card, then
  // the phase and side controls and the heatmaps they apply to.

  // Player chips
  scout.appendChild(el(`<div class="scout-tabs"></div>`));

  // The selected player's card: nickname, stats and a short description.
  scout.appendChild(el(`<div class="scout-main"></div>`));

  // Phase and side controls: sticky, directly above the heatmaps.
  scout.appendChild(renderControls(state));

  // Heatmaps: the personal one (a persistent canvas, so changing phase, side or
  // player cross-fades) plus the team one.
  const maps = el(`<div class="scout-maps"></div>`);
  maps.appendChild(
    el(`
      <div class="heatmap-card player-heat">
        <div class="heatmap-head"><h4></h4><div class="right"></div></div>
        <div class="heatmap-canvas-wrap">
          <canvas></canvas>
          <div class="heat-empty hidden"></div>
        </div>
      </div>
    `),
  );
  scout.appendChild(maps);

  // Secondary blocks: the selected player's top zones, team patterns, actions.
  const side = el(`<div class="scout-side"></div>`);
  side.appendChild(el(`<div class="player-zones"></div>`));
  side.appendChild(el(`<div class="threat"></div>`));
  scout.appendChild(side);
  appendQuickActions(state, side);

  body.appendChild(scout);

  watchStickyControls(state);

  renderScoutTeam(state);
  renderTeamPatterns(state);
  void renderTeamHeat(state);
}

/** Shadow under the sticky phase/side panel once it sticks to the top. */
function watchStickyControls(state: RoomOverlayState): void {
  const body = state.shell.body;
  const ctrl = body.querySelector<HTMLDivElement>(".ctrl-block");
  if (!ctrl) return;
  let stuck = false;
  body.addEventListener(
    "scroll",
    () => {
      const isStuck =
        ctrl.getBoundingClientRect().top - body.getBoundingClientRect().top <= 0.5;
      if (isStuck !== stuck) {
        stuck = isStuck;
        ctrl.classList.toggle("stuck", stuck);
      }
    },
    { passive: true },
  );
}

const PHASE_FAMILIES: PhaseFamily[] = ["opening", "mid", "late"];
const SIDES: Side[] = ["ct", "t"];

function renderControls(state: RoomOverlayState): HTMLElement {
  const wrap = el(`<div class="ctrl-block"></div>`);

  // Changing phase or side does not touch the player card; only the two
  // heatmaps are redrawn, with a cross-fade, so an expanded description is not
  // collapsed.
  const onChange = (): void => {
    refreshControls(state);
    renderPlayerHeat(state);
    void renderTeamHeat(state);
  };

  const phaseRow = el(`<div class="ctrl-row"></div>`);
  phaseRow.appendChild(el(`<span class="ctrl-label">${escapeHtml(t("controls.phase"))}</span>`));
  const phaseSeg = el(
    `<div class="seg has-thumb" data-seg="phase" style="--n:${PHASE_FAMILIES.length};--idx:${PHASE_FAMILIES.indexOf(state.phaseFamily)}"><span class="seg-thumb"></span></div>`,
  );
  for (const family of PHASE_FAMILIES) {
    const b = document.createElement("button");
    b.textContent = family;
    if (state.phaseFamily === family) b.classList.add("on");
    b.addEventListener("click", () => {
      if (state.phaseFamily === family) return;
      state.phaseFamily = family;
      onChange();
    });
    phaseSeg.appendChild(b);
  }
  phaseRow.appendChild(phaseSeg);
  wrap.appendChild(phaseRow);

  const sideRow = el(`<div class="ctrl-row"></div>`);
  sideRow.appendChild(el(`<span class="ctrl-label">${escapeHtml(t("controls.side"))}</span>`));
  const sideSeg = el(
    `<div class="seg has-thumb side-${state.side}" data-seg="side" style="--n:${SIDES.length};--idx:${SIDES.indexOf(state.side)}"><span class="seg-thumb"></span></div>`,
  );
  for (const s of SIDES) {
    const b = document.createElement("button");
    b.textContent = s.toUpperCase();
    if (state.side === s) b.classList.add("on");
    b.addEventListener("click", () => {
      if (state.side === s) return;
      state.side = s;
      onChange();
    });
    sideSeg.appendChild(b);
  }
  sideRow.appendChild(sideSeg);
  wrap.appendChild(sideRow);

  return wrap;
}

function renderScoutTeam(state: RoomOverlayState): void {
  const tabs = state.shell.body.querySelector<HTMLDivElement>(".scout-tabs");
  if (!tabs) return;
  tabs.innerHTML = "";
  scoutedPlayers(state).forEach((p, i) => {
    tabs.appendChild(buildChip(state, p, i));
  });
}

function buildChip(state: RoomOverlayState, p: ScoutPlayer, index = 0): HTMLElement {
  const chip = el(`<button class="player-chip"></button>`);
  chip.dataset.pid = p.player_id;
  chip.style.setProperty("--i", String(index)); // stagger for the entrance animation
  if (p.player_id === state.selectedPlayerId) chip.classList.add("on");
  if (chipHasNoData(p)) chip.classList.add("no-data");
  const loading = p.status === "loading" || p.status === "pending";
  const ar = openingAggression(p.profile);
  const avUrl = safeAvatarUrl(p.avatar);
  const avStyle = avUrl
    ? ` style="background-image:url('${escapeAttr(avUrl)}');color:transparent"`
    : "";
  chip.appendChild(el(`<div class="av"${avStyle}>${escapeHtml((p.nickname || "?").slice(0, 2))}</div>`));
  chip.appendChild(el(`<span class="nm">${escapeHtml(p.nickname)}</span>`));
  chip.appendChild(el(`<span class="agg">${aggMeterHtml(ar, { size: "xs", loading })}</span>`));
  chip.classList.toggle("hot", ar !== null && ar >= 0.5);
  chip.addEventListener("click", () => {
    state.selectedPlayerId = p.player_id;
    state.shell.body
      .querySelectorAll<HTMLButtonElement>(".player-chip")
      .forEach((c) => c.classList.toggle("on", c.dataset.pid === p.player_id));
    renderSelectedPlayer(state);
  });
  return chip;
}

function updateChip(state: RoomOverlayState, p: ScoutPlayer): void {
  const chip = state.shell.body.querySelector<HTMLButtonElement>(
    `.player-chip[data-pid="${cssEscape(p.player_id)}"]`,
  );
  if (!chip) return;
  chip.classList.toggle("no-data", chipHasNoData(p));
  const agg = chip.querySelector<HTMLSpanElement>(".agg");
  if (agg) {
    const ar = openingAggression(p.profile);
    const loading = p.status === "loading" || p.status === "pending";
    updateAggMeter(agg, ar, { loading });
    // Kept for backward compatibility with existing styling hooks.
    agg.classList.toggle("hot", ar !== null && ar >= 0.5);
    chip.classList.toggle("hot", ar !== null && ar >= 0.5);
  }
}

function selectDefaultPlayer(state: RoomOverlayState): void {
  const players = scoutedPlayers(state);
  if (state.selectedPlayerId && players.some((p) => p.player_id === state.selectedPlayerId)) {
    renderSelectedPlayer(state);
    return;
  }
  // Prefer a player who actually has something to show (ready/building with a
  // sample) over an "ok"-but-empty one, then any ok, then anyone.
  const firstWithData =
    players.find(
      (p) => p.status === "ok" && !!p.profile && readProfilePresentation(p.profile).hasFeatures,
    ) ??
    players.find((p) => p.status === "ok") ??
    players[0];
  state.selectedPlayerId = firstWithData?.player_id ?? null;
  state.shell.body
    .querySelectorAll<HTMLButtonElement>(".player-chip")
    .forEach((c) => c.classList.toggle("on", c.dataset.pid === state.selectedPlayerId));
  renderSelectedPlayer(state);
}

function selected(state: RoomOverlayState): ScoutPlayer | undefined {
  return state.players.find((x) => x.player_id === state.selectedPlayerId);
}

function renderSelectedPlayer(state: RoomOverlayState): void {
  renderPlayerInfoPane(state);
  renderPlayerHeat(state);
  renderPlayerZones(state);
}

function renderPlayerInfoPane(state: RoomOverlayState): void {
  const main = state.shell.body.querySelector<HTMLDivElement>(".scout-main");
  if (!main) return;
  const p = selected(state);
  main.innerHTML = "";

  if (!p) {
    main.appendChild(
      makeEmpty(t("room.empty.pickPlayerTitle"), t("room.empty.pickPlayerBody")),
    );
    return;
  }
  if (p.status === "loading" || p.status === "pending") {
    main.appendChild(el(`<div class="skel" style="height:46px"></div>`));
    main.appendChild(el(`<div class="skel" style="height:64px"></div>`));
    main.appendChild(el(`<div class="skel" style="height:72px"></div>`));
    return;
  }
  if (p.status === "error") {
    // p.error is kept raw for logging; only the friendly text reaches the DOM.
    main.appendChild(makeEmpty(t("common.loadError"), humanizeError(p.error), true));
    return;
  }
  // A genuine 404 and a read-time `empty` profile are the only honest "no data"
  // states.
  const pres = p.profile ? readProfilePresentation(p.profile) : null;
  if (p.status === "no_data" || !p.profile || pres?.status === "empty") {
    main.appendChild(
      makeEmpty(
        t("room.empty.noPlayerInfo", { name: p.nickname }),
        state.selectedMap
          ? t("room.empty.notEnoughMatches", { map: state.selectedMap })
          : t("room.empty.serviceOrNoMap"),
      ),
    );
    return;
  }
  // The profile is still being built, so there is nothing to draw yet.
  if (pres && !pres.hasFeatures) {
    main.appendChild(
      makeEmpty(t("common.profileBuilding"), pendingPlaceholderText(pres.pending)),
    );
    return;
  }

  // Identity line for the selected player: the real FACEIT avatar, falling back
  // to initials, with ELO and the level ring to the right of the nickname.
  const avatarUrl = safeAvatarUrl(p.avatar);
  const avatarStyle = avatarUrl
    ? ` style="background-image:url('${escapeAttr(avatarUrl)}');color:transparent"`
    : "";
  main.appendChild(
    el(`
      <div class="id-card compact">
        <div class="id-avatar"${avatarStyle}>${escapeHtml((p.nickname || "?").slice(0, 2))}</div>
        <div class="id-meta"><div class="id-name">${escapeHtml(p.nickname)}</div></div>
        <div class="id-badges">
          ${p.elo != null ? `<span class="elo" title="FACEIT ELO">${p.elo} ELO</span>` : ""}
          ${levelRingHtml(p.level, "m")}
        </div>
      </div>
    `),
  );
  // Honest progress line for a profile that is still building, or ready with
  // some demos pending. The data is rendered exactly as if ready, with the line
  // only qualifying how complete it is.
  if (pres) {
    const line = profileProgressLine(pres);
    if (line) main.appendChild(el(`<div class="build-chip">${escapeHtml(line)}</div>`));
  }
  main.appendChild(renderPlayerInfo(p.profile));
}

/**
 * The selected player's heatmap. The card and canvas live in the scaffold
 * permanently: changing player, phase or side repaints the same canvas, and
 * paintHeatmap cross-fades instead of recreating the DOM.
 */
function renderPlayerHeat(state: RoomOverlayState): void {
  const card = state.shell.body.querySelector<HTMLDivElement>(".player-heat");
  if (!card) return;
  const head = card.querySelector<HTMLHeadingElement>("h4");
  const canvas = card.querySelector<HTMLCanvasElement>("canvas");
  const empty = card.querySelector<HTMLDivElement>(".heat-empty");
  if (!head || !canvas || !empty) return;

  const p = selected(state);
  head.innerHTML = `${p ? `<span class="hm-nick">${escapeHtml(p.nickname)}</span> · ` : ""}${escapeHtml(state.phaseFamily)} · ${escapeHtml(state.selectedMap ?? "")} · ${state.side.toUpperCase()}`;

  const showEmpty = (msg: string): void => {
    canvas.classList.remove("painted"); // the canvas fades out via a CSS transition
    empty.textContent = msg;
    empty.classList.remove("hidden");
  };

  if (!p) {
    showEmpty(t("room.heat.pickPlayer"));
    return;
  }
  if (p.status === "loading" || p.status === "pending") {
    showEmpty(t("room.heat.loading"));
    return;
  }
  if (p.status !== "ok" || !p.profile) {
    showEmpty(t("room.heat.noData"));
    return;
  }
  const pres = readProfilePresentation(p.profile);
  // Heatmap is gated on actual grid data (stored replay tracks OR read-time
  // features), NOT on the textual profile, a player can have stored movement
  // yet no compatible features. Status only picks the placeholder text below when
  // there is nothing to draw.
  const grid =
    p.profile.radar && state.selectedMap
      ? gridFor(p.profile, state.phaseFamily, state.side)
      : null;
  if (grid && p.profile.radar && state.selectedMap) {
    empty.classList.add("hidden");
    void paintHeatmap(canvas, state.selectedMap, p.profile.radar, [{ grid, ramp: state.side }]);
    return;
  }
  if (pres.status === "building" && !pres.hasFeatures) {
    // Demos are still being processed, so there is nothing to draw yet. This is
    // not the same as having no data.
    showEmpty(t("room.heat.building"));
  } else if (!p.profile.radar || !state.selectedMap) {
    showEmpty(t("room.heat.noData"));
  } else {
    showEmpty(
      t("room.heat.noPhaseData", {
        phase: state.phaseFamily,
        side: state.side.toUpperCase(),
      }),
    );
  }
}

/** The selected player's top zones, below the heatmaps so they are not pushed
 *  down. */
function renderPlayerZones(state: RoomOverlayState): void {
  const host = state.shell.body.querySelector<HTMLDivElement>(".player-zones");
  if (!host) return;
  host.innerHTML = "";
  const p = selected(state);
  if (!p || p.status !== "ok" || !p.profile) return;
  const zones = renderTopZones(p.profile);
  if (zones) host.appendChild(zones);
}

/** Exported for unit tests (team-patterns card rendering). */
export function renderTeamPatterns(
  state: Pick<RoomOverlayState, "shell" | "players" | "team" | "match">,
): void {
  const side = state.shell.body.querySelector<HTMLDivElement>(".scout-side");
  if (!side) return;
  const likes: ScoutPlayerLike[] = scoutedPlayers(state).map((p) => ({
    nickname: p.nickname,
    openingAggression: openingAggression(p.profile),
    // An empty profile carries null aggression, which buildTeamPatterns already
    // filters out, so "ok" is a sufficient hasData signal here.
    hasData: p.status === "ok",
  }));
  const patterns: TeamPattern[] = buildTeamPatterns(likes);
  // No patterns means no card: an empty "profiles are loading" placeholder is
  // not shown, and the block appears only together with its data.
  if (patterns.length === 0) {
    side.querySelector(".threat")?.remove();
    return;
  }
  let host = side.querySelector<HTMLDivElement>(".threat");
  if (!host) {
    host = el(`<div class="threat"></div>`) as HTMLDivElement;
    side.prepend(host);
  }
  const title = t("room.teamPatterns", {
    team: escapeHtml(factionName(state, state.team)),
  });
  const items = patterns
    .map(
      (pat) => `
      <div class="threat-item ${pat.severity === "crit" ? "crit" : ""}">
        <span class="pin">${pat.severity === "crit" ? "!!" : pat.severity === "warn" ? "!" : "i"}</span>
        <div>${escapeHtml(pat.text)}</div>
        <span class="who">${escapeHtml(pat.who)}</span>
      </div>`,
    )
    .join("");
  host.innerHTML = `<h5>${title}</h5><div class="threat-list">${items}</div>`;
}

async function renderTeamHeat(state: RoomOverlayState): Promise<void> {
  const maps = state.shell.body.querySelector<HTMLDivElement>(".scout-maps");
  if (!maps) return;
  let host = maps.querySelector<HTMLDivElement>(".team-heat");
  if (!host) {
    host = el(`
      <div class="team-heat">
        <div class="team-heat-head">
          <h5></h5>
          <div class="team-heat-toggle"></div>
        </div>
        <div class="team-heat-img"><canvas></canvas></div>
      </div>
    `) as HTMLDivElement;
    maps.appendChild(host);
    buildTeamHeatToggle(state, host);
  }
  const head = host.querySelector<HTMLHeadingElement>("h5");
  if (head) head.textContent = t("room.teamHeatWithMap", { map: state.selectedMap ?? "" });

  const canvas = host.querySelector<HTMLCanvasElement>("canvas");
  if (!canvas || !state.selectedMap) return;

  const layers: HeatLayer[] = [];
  const radar = anyRadar(state);
  if (!radar) {
    return;
  }
  const f1Grid = teamGrid(state, "faction1");
  const f2Grid = teamGrid(state, "faction2");
  if (state.teamHeatMode === "faction1" && f1Grid) layers.push({ grid: f1Grid, ramp: "ct" });
  if (state.teamHeatMode === "faction2" && f2Grid) layers.push({ grid: f2Grid, ramp: "t" });
  if (state.teamHeatMode === "both") {
    if (f1Grid) layers.push({ grid: f1Grid, ramp: "ct" });
    if (f2Grid) layers.push({ grid: f2Grid, ramp: "t" });
  }
  if (layers.length === 0) return;
  await paintHeatmap(canvas, state.selectedMap, radar, layers);
}

function buildTeamHeatToggle(state: RoomOverlayState, host: HTMLDivElement): void {
  const toggle = host.querySelector<HTMLDivElement>(".team-heat-toggle");
  if (!toggle) return;
  const modes: Array<{ mode: TeamHeatMode; label: string; cls: string }> = [
    { mode: "faction1", label: factionShort(state, "faction1"), cls: "you" },
    { mode: "faction2", label: factionShort(state, "faction2"), cls: "enemy" },
    // The same naming as the side segment in the profile overlay and in the
    // settings.
    { mode: "both", label: t("controls.both"), cls: "both" },
  ];
  toggle.innerHTML = "";
  for (const m of modes) {
    const b = document.createElement("button");
    b.className = m.cls;
    if (state.teamHeatMode === m.mode) b.classList.add("on");
    b.innerHTML = `<span class="pip ${m.cls}"></span>${escapeHtml(m.label)}`;
    b.addEventListener("click", () => {
      state.teamHeatMode = m.mode;
      toggle
        .querySelectorAll("button")
        .forEach((x) => x.classList.toggle("on", x === b));
      void renderTeamHeat(state);
    });
    toggle.appendChild(b);
  }
}

/** Quick-actions card, with working actions only. Exported for unit tests. */
export function appendQuickActions(
  state: Pick<RoomOverlayState, "players" | "selectedPlayerId">,
  side: HTMLElement,
): void {
  const card = el(`<div class="insight-card"><h4>${escapeHtml(t("room.quickActions"))}</h4><div class="quick-actions"></div></div>`);
  const actions = card.querySelector<HTMLDivElement>(".quick-actions")!;

  const openBtn = el(
    `<a class="btn small primary" target="_blank" rel="noopener noreferrer">${escapeHtml(t("room.openProfile"))}</a>`,
  ) as HTMLAnchorElement;
  const refreshHref = (): void => {
    const p = state.players.find((x) => x.player_id === state.selectedPlayerId);
    openBtn.href = p ? `https://www.faceit.com/en/players/${encodeURIComponent(p.nickname)}` : "#";
  };
  refreshHref();
  openBtn.addEventListener("mouseenter", refreshHref);
  openBtn.addEventListener("click", refreshHref);
  actions.appendChild(openBtn);

  side.appendChild(card);
}

// ─── Heatmap painting ────────────────────────────────────

interface HeatLayer {
  grid: DecodedGrid;
  ramp: Side;
}

async function paintHeatmap(
  canvas: HTMLCanvasElement,
  mapName: string,
  radar: RadarTransformPayload,
  layers: HeatLayer[],
): Promise<void> {
  // Cross-fade: a snapshot of the previous heatmap is laid over the canvas, the
  // new one is drawn underneath, and the snapshot then dissolves. Without this,
  // changing phase, side or player would swap the image abruptly.
  const ghost = makeHeatGhost(canvas);
  canvas.width = radar.width;
  canvas.height = radar.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    fadeHeatGhost(ghost);
    return;
  }
  try {
    const img = await loadRadarImage(mapName);
    ctx.drawImage(img, 0, 0, radar.width, radar.height);
    for (const layer of layers) {
      renderHeatmap(ctx, layer.grid, {
        width: radar.width,
        height: radar.height,
        colorRamp: layer.ramp,
      });
    }
    // Fade in on the first paint. Later repaints do not reset the class, so
    // there is no flicker.
    canvas.classList.add("painted");
  } catch (e) {
    console.warn("[prefire] team heatmap render failed:", e);
  } finally {
    fadeHeatGhost(ghost);
  }
}

/** A snapshot of the canvas's current content, laid over it for the cross-fade. */
function makeHeatGhost(canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  const wrap = canvas.parentElement;
  if (!wrap || !canvas.classList.contains("painted") || canvas.width === 0) return null;
  // Rapid clicks: do not accumulate a stack of snapshots.
  wrap.querySelectorAll(".heat-ghost").forEach((g) => g.remove());
  const ghost = document.createElement("canvas");
  ghost.width = canvas.width;
  ghost.height = canvas.height;
  ghost.className = "heat-ghost";
  try {
    ghost.getContext("2d")?.drawImage(canvas, 0, 0);
  } catch {
    return null;
  }
  wrap.appendChild(ghost);
  return ghost;
}



function fadeHeatGhost(ghost: HTMLCanvasElement | null): void {
  if (!ghost) return;
  // Double rAF: the snapshot is guaranteed to be in a frame before the
  // transition starts.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => ghost.classList.add("fade"));
  });
  ghost.addEventListener("transitionend", () => ghost.remove(), { once: true });
  window.setTimeout(() => ghost.remove(), 700); // safety net
}

function gridFor(
  profile: PlayerMapProfileResponse,
  phaseFamily: PhaseFamily,
  side: Side,
): DecodedGrid | null {
  const grids = profile.decoded_grids ?? {};
  const key = `${phaseFamily}_grid_${side}`;
  const payload = (grids as Record<string, GridPayload | null | undefined>)[key];
  if (!payload) return null;
  try {
    return decodeGrid(payload);
  } catch {
    return null;
  }
}

/**
 * Sum a faction's heatmap grids. Only `status === "ok"` profiles count: while
 * a map switch is in flight the players are "loading" and any profile still
 * attached belongs to the PREVIOUS map, painting it would overlay old-map
 * grids on the new map's radar. Exported for unit tests.
 */
export function teamGrid(
  state: Pick<RoomOverlayState, "players" | "phaseFamily" | "side">,
  faction: Faction,
): DecodedGrid | null {
  const grids: DecodedGrid[] = [];
  for (const p of state.players) {
    if (p.faction !== faction || p.status !== "ok" || !p.profile) continue;
    const g = gridFor(p.profile, state.phaseFamily, state.side);
    if (g) grids.push(g);
  }
  return sumGrids(grids);
}

/** First radar among loaded (`ok`) profiles, see teamGrid on why the status
 *  gate matters. Exported for unit tests. */
export function anyRadar(
  state: Pick<RoomOverlayState, "players">,
): RadarTransformPayload | null {
  for (const p of state.players) {
    if (p.status === "ok" && p.profile?.radar) return p.profile.radar;
  }
  return null;
}

// ─── Small UI utilities ──────────────────────────────────

function refreshTeamToggle(state: RoomOverlayState): void {
  state.shell.body
    .querySelectorAll<HTMLButtonElement>(".scout-team-toggle button")
    .forEach((b, i) => {
      const faction: Faction = i === 0 ? "faction1" : "faction2";
      b.classList.toggle("on", state.team === faction);
    });
  // Rebuild the heat toggle labels/active state for the new default.
  const host = state.shell.body.querySelector<HTMLDivElement>(".team-heat");
  if (host) buildTeamHeatToggle(state, host);
}

function refreshMapTabs(state: RoomOverlayState): void {
  state.shell.body.querySelectorAll<HTMLButtonElement>(".map-tab").forEach((tab) => {
    tab.classList.toggle("active", tab.textContent === state.selectedMap);
  });
}

function refreshControls(state: RoomOverlayState): void {
  const body = state.shell.body;
  const phaseSeg = body.querySelector<HTMLDivElement>('.seg[data-seg="phase"]');
  if (phaseSeg) {
    phaseSeg.style.setProperty(
      "--idx",
      String(Math.max(0, PHASE_FAMILIES.indexOf(state.phaseFamily))),
    );
    phaseSeg.querySelectorAll("button").forEach((b) => {
      b.classList.toggle("on", b.textContent?.trim().toLowerCase() === state.phaseFamily);
    });
  }
  const sideSeg = body.querySelector<HTMLDivElement>('.seg[data-seg="side"]');
  if (sideSeg) {
    sideSeg.classList.remove("side-ct", "side-t");
    sideSeg.classList.add(`side-${state.side}`);
    sideSeg.style.setProperty("--idx", String(Math.max(0, SIDES.indexOf(state.side))));
    sideSeg.querySelectorAll("button").forEach((b) => {
      b.classList.toggle("on", b.textContent?.trim().toLowerCase() === state.side);
    });
  }
}

function updateMatchSub(state: RoomOverlayState): void {
  const sub = state.shell.body.querySelector<HTMLDivElement>(".mr-sub");
  if (!sub) return;
  const parts: string[] = [];
  if (state.match?.competition) parts.push(state.match.competition);
  if (state.match?.best_of) parts.push(`BO${state.match.best_of}`);
  if (state.selectedMap) parts.push(state.selectedMap);
  sub.textContent = parts.join(" · ") || "5v5";
}

function factionShort(state: RoomOverlayState, faction: Faction): string {
  const name = factionName(state, faction);
  return name.length > 8 ? `${name.slice(0, 7)}…` : name;
}

function makeEmpty(title: string, body: string, isError = false): HTMLElement {
  const icon = isError
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`;
  return el(`
    <div class="empty-state ${isError ? "error" : ""}">
      <div class="empty-icon">${icon}</div>
      <h4>${escapeHtml(title)}</h4>
      <p>${escapeHtml(body)}</p>
    </div>
  `);
}

function renderError(state: RoomOverlayState, title: string, body: string): void {
  state.shell.body.innerHTML = "";
  state.shell.body.appendChild(makeEmpty(title, body, true));
}

function formatError(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function cssEscape(s: string): string {
  // Player ids are FACEIT GUIDs, but be defensive for attribute selectors.
  return s.replace(/["\\]/g, "\\$&");
}

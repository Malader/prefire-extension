import type { PlayerMapProfileResponse } from "../../shared/api-types";
import { BETA_MAPS, faceitMapToDisplay, matchMapName } from "../../shared/constants";
import { sendMessage } from "../../shared/messaging";
import { t } from "../../shared/i18n";
import { escapeHtml as esc } from "../../shared/sanitize";
import { readProfilePresentation } from "../../shared/profile-status";
import { decodeGrid, type DecodedGrid } from "../../render/grid-decoder";
import { paintHeatmap, type HeatLayer } from "../../render/heatmap-paint";
import { sumGrids } from "./team-aggregate";
import { isJustNow, relTimeCompact } from "../../shared/rel-time";

type Faction = "faction1" | "faction2";

type PhaseFamily = "opening" | "mid" | "late";

type Side = "ct" | "t";
const PHASE_FAMILIES: PhaseFamily[] = ["opening", "mid", "late"];
const SIDES: Side[] = ["ct", "t"];

export type HeatTarget =
  | {
      kind: "player";
      playerId: string;
      nickname: string;
    }
  | {
      kind: "team";
      faction: Faction;
    };

export interface TeamNames {
  faction1: string | null;
  faction2: string | null;
}

export interface HeatmapViewPlayer {
  player_id: string;
  nickname: string;
  faction: Faction;
}

export interface HeatmapViewOpts {
  onTarget?(target: HeatTarget | null): void;
}

export interface HeatmapView {
  el: HTMLElement;
  setRoster(players: HeatmapViewPlayer[]): void;
  setTeamNames(names: TeamNames): void;
  setRoomMap(mapId: string | null): void;
  activate(): void;
  deactivate(): void;
  showPlayer(playerId: string, nickname: string): void;
  noteSelection(playerId: string, nickname: string): void;
  destroy(): void;
}

export function mountHeatmapView(opts: HeatmapViewOpts): HeatmapView {
  let destroyed = false;
  let activated = false;
  let roster: HeatmapViewPlayer[] = [];
  let roomMapId: string | null = null;
  let phase: PhaseFamily = "opening";
  let side: Side = "ct";
  let target: HeatTarget | null = null;
  let prevTarget: HeatTarget | null = null;
  let mapName: string | null = null;
  let mapPromise: Promise<string | null> | null = null;
  let mapGeneration = 0;
  let mapsFailed = false;
  let teamNames: TeamNames = { faction1: null, faction2: null };
  const cache = new Map<string, PlayerMapProfileResponse | "no_data">();
  const inflight = new Map<string, Promise<void>>();
  const failed = new Set<string>();

  // Each selection starts a render. One team render can queue several paints as rows arrive.
  let renderToken = 0;
  let paintSequence = 0;
  let paintChain: Promise<void> = Promise.resolve();
  const el = document.createElement("div");
  el.className = "heat";
  el.innerHTML = `
    <div class="heat-teams"></div>
    <div class="heat-ctrls">
      <div class="ctrl-row">
        <span class="ctrl-label">${esc(t("controls.phase"))}</span>
        <div class="seg has-thumb" role="group" aria-label="${esc(t("controls.phase"))}" data-seg="phase" style="--n:${PHASE_FAMILIES.length};--idx:0">
          <span class="seg-thumb"></span>
        </div>
      </div>
      <div class="ctrl-row">
        <span class="ctrl-label">${esc(t("controls.side"))}</span>
        <div class="seg has-thumb side-ct" role="group" aria-label="${esc(t("controls.side"))}" data-seg="side" style="--n:${SIDES.length};--idx:0">
          <span class="seg-thumb"></span>
        </div>
      </div>
    </div>
    <div class="heat-view">
      <canvas></canvas>
      <div class="heat-empty" role="status" aria-live="polite"></div>
    </div>
    <div class="heat-cap" hidden>
      <div class="heat-cap-main"></div>
      <div class="heat-cap-sub"></div>
      <div class="heat-cap-build" hidden></div>
    </div>
    <div class="heat-progress" role="status" aria-live="polite" hidden></div>
  `;

  const teamsEl = el.querySelector<HTMLDivElement>(".heat-teams")!;
  const capEl = el.querySelector<HTMLDivElement>(".heat-cap")!;
  const capMainEl = el.querySelector<HTMLDivElement>(".heat-cap-main")!;
  const capSubEl = el.querySelector<HTMLDivElement>(".heat-cap-sub")!;
  const capBuildEl = el.querySelector<HTMLDivElement>(".heat-cap-build")!;
  const phaseSeg = el.querySelector<HTMLDivElement>('.seg[data-seg="phase"]')!;
  const sideSeg = el.querySelector<HTMLDivElement>('.seg[data-seg="side"]')!;
  const canvas = el.querySelector<HTMLCanvasElement>("canvas")!;
  const emptyEl = el.querySelector<HTMLDivElement>(".heat-empty")!;
  const progressEl = el.querySelector<HTMLDivElement>(".heat-progress")!;
  for (const family of PHASE_FAMILIES) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = family;
    b.dataset.phase = family;
    b.setAttribute("aria-pressed", String(family === phase));
    if (family === phase) b.classList.add("on");
    b.addEventListener("click", () => {
      if (phase === family) return;
      phase = family;
      refreshControls();
      void render();
    });
    phaseSeg.appendChild(b);
  }
  for (const s of SIDES) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = s.toUpperCase();
    b.dataset.side = s;
    b.setAttribute("aria-pressed", String(s === side));
    if (s === side) b.classList.add("on");
    b.addEventListener("click", () => {
      if (side === s) return;
      side = s;
      refreshControls();
      void render();
    });
    sideSeg.appendChild(b);
  }

  function setTarget(next: HeatTarget | null): void {
    prevTarget = target;
    target = next;
    refreshTeamButtons();
    opts.onTarget?.(target);
    void render();
  }

  function teamLabel(faction: Faction): string {
    const real = teamNames[faction]?.trim();
    return real || t(faction === "faction1" ? "team.team1" : "team.team2");
  }

  function refreshTeamButtons(): void {
    const factions: Faction[] = ["faction1", "faction2"];
    for (const faction of factions) {
      const has = roster.some((p) => p.faction === faction);
      let btn = teamsEl.querySelector<HTMLButtonElement>(`.heat-team[data-faction="${faction}"]`);
      if (!has) {
        btn?.remove();
        continue;
      }
      if (!btn) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.className = "heat-team";
        btn.dataset.faction = faction;
        btn.addEventListener("click", () => {
          if (target?.kind === "team" && target.faction === faction) {
            setTarget(prevTarget);
            return;
          }
          setTarget({ kind: "team", faction });
        });
        if (faction === "faction1") teamsEl.prepend(btn);
        else teamsEl.appendChild(btn);
      }
      btn.textContent = teamLabel(faction);
      btn.title = t("panel.heatTeamTitle", { team: teamLabel(faction) });

      const on = target?.kind === "team" && target.faction === faction;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", String(on));
      btn.disabled = unsupportedMapDisplay() !== null;
    }
  }

  function refreshControls(): void {
    const off = unsupportedMapDisplay() !== null;
    phaseSeg.style.setProperty("--idx", String(Math.max(0, PHASE_FAMILIES.indexOf(phase))));
    phaseSeg.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      b.classList.toggle("on", b.dataset.phase === phase);
      b.setAttribute("aria-pressed", String(b.dataset.phase === phase));
      b.disabled = off;
    });
    sideSeg.classList.remove("side-ct", "side-t");
    sideSeg.classList.add(`side-${side}`);
    sideSeg.style.setProperty("--idx", String(Math.max(0, SIDES.indexOf(side))));
    sideSeg.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      b.classList.toggle("on", b.dataset.side === side);
      b.setAttribute("aria-pressed", String(b.dataset.side === side));
      b.disabled = off;
    });
    el.classList.toggle("heat-off", off);
  }

  function resolveMapName(): Promise<string | null> {
    if (mapName) return Promise.resolve(mapName);
    if (!mapPromise) {
      const generation = ++mapGeneration;
      const forget = (): null => {
        if (generation === mapGeneration) mapPromise = null;
        mapsFailed = true;
        return null;
      };
      mapPromise = sendMessage({ kind: "list_maps" })
        .then((res) => {
          if (destroyed) return null;
          if (!res.ok) return forget();
          const names = res.data.maps
            .filter((m) => m.has_radar && BETA_MAPS.has(m.name.toLowerCase()))
            .map((m) => m.name);
          if (names.length === 0) return forget();
          mapsFailed = false;
          mapName = (roomMapId ? matchMapName(roomMapId, names) : null) ?? names[0];
          return mapName;
        })
        .catch(forget);
    }
    return mapPromise;
  }

  function unsupportedMapDisplay(): string | null {
    if (!roomMapId) return null;
    const display = faceitMapToDisplay(roomMapId);
    return BETA_MAPS.has(display.toLowerCase()) ? null : display;
  }

  function showEmpty(msg: string): void {
    canvas.classList.remove("painted");
    emptyEl.textContent = msg;
    emptyEl.hidden = false;
  }

  function showProgress(done: number, total: number): void {
    if (done >= total) {
      progressEl.hidden = true;
      return;
    }
    progressEl.hidden = false;
    progressEl.textContent = t("panel.heatTeamProgress", { done, n: total });
  }

  function gridOf(profile: PlayerMapProfileResponse): DecodedGrid | null {
    const payload = profile.decoded_grids?.[`${phase}_grid_${side}`];
    if (!payload) return null;
    try {
      return decodeGrid(payload);
    } catch {
      return null;
    }
  }

  function targetIds(): string[] {
    if (!target) return [];
    if (target.kind === "player") return [target.playerId];
    const faction = target.faction;
    return roster.filter((p) => p.faction === faction).map((p) => p.player_id);
  }

  function renderCaption(drawn: string[], all: string[], map: string | null): void {
    if (!target || !map) {
      capEl.hidden = true;
      return;
    }
    const subject = target.kind === "player" ? target.nickname : teamLabel(target.faction);
    capMainEl.textContent = `DEMO · ${subject} · ${phase} · ${map.toLowerCase()} · ${side.toUpperCase()}`;

    // The sample size counts visible layers. Pending work covers the whole selection.
    let matches = 0;
    let players = 0;
    let lastAt = "";
    for (const id of drawn) {
      const entry = cached(id, map);
      if (!entry || entry === "no_data") continue;
      players++;
      matches += readProfilePresentation(entry).matchesUsed;

      const at = entry.last_match_at ?? "";
      if (at && at > lastAt) lastAt = at;
    }
    let pending = 0;
    for (const id of all) {
      const entry = cached(id, map);
      if (!entry || entry === "no_data") continue;
      pending += readProfilePresentation(entry).pending;
    }
    const parts: string[] = [];
    if (target.kind === "team" && players > 0) {
      parts.push(t("panel.heatCapPlayers", { n: players }));
    }
    if (matches > 0) parts.push(t("panel.heatCapMatches", { n: matches }));
    if (isJustNow(lastAt)) parts.push(t("panel.heatCapLastNow"));
    else {
      const rel = relTimeCompact(lastAt);
      if (rel) parts.push(t("panel.heatCapLast", { ago: rel }));
    }
    capSubEl.textContent = parts.join(" · ");
    capSubEl.hidden = parts.length === 0;
    capBuildEl.textContent = pending > 0 ? t("profile.pendingProcessing", { n: pending }) : "";
    capBuildEl.hidden = pending === 0;
    capEl.hidden = false;
  }

  function profileKey(playerId: string, map: string): string {
    return `${playerId}|${map}`;
  }

  function cached(playerId: string, map: string): PlayerMapProfileResponse | "no_data" | undefined {
    return cache.get(profileKey(playerId, map));
  }

  function fetchProfile(playerId: string, map: string): Promise<void> {
    const key = profileKey(playerId, map);
    if (cache.has(key)) return Promise.resolve();
    const running = inflight.get(key);
    if (running) return running;
    const run = (async () => {
      try {
        // The player ID identifies a local cache entry. Only the map name goes to the sample provider.
        const res = await sendMessage({
          kind: "get_player_profile",
          map_name: map,
        });
        if (destroyed) return;
        if (res.ok) {
          cache.set(key, res.data);
          failed.delete(key);
        } else if (res.error === "PROFILE_NOT_FOUND") {
          cache.set(key, "no_data");
          failed.delete(key);
        } else {
          failed.add(key);
        }
      } catch {
        failed.add(key);
      }
    })().finally(() => {
      inflight.delete(key);
    });
    inflight.set(key, run);
    return run;
  }

  function paintFromCache(token: number, ids: string[], map: string): boolean {
    if (destroyed || token !== renderToken) return false;
    const grids: DecodedGrid[] = [];
    const drawn: string[] = [];
    let radar: PlayerMapProfileResponse["radar"] = null;
    let anyProfile = false;
    let anyBuilding = false;
    for (const id of ids) {
      const entry = cached(id, map);
      if (!entry || entry === "no_data") continue;
      anyProfile = true;
      if (!radar && entry.radar) radar = entry.radar;
      const grid = gridOf(entry);
      if (grid) {
        grids.push(grid);
        drawn.push(id);
        continue;
      }
      const pres = readProfilePresentation(entry);
      if (pres.status === "building" && !pres.hasFeatures) anyBuilding = true;
    }
    renderCaption(drawn, ids, map);

    const summed = sumGrids(grids);
    if (!summed || !radar) {
      const settled = ids.every((id) => !inflight.has(profileKey(id, map)));
      const anyFailed = ids.some((id) => failed.has(profileKey(id, map)));
      if (anyProfile && anyBuilding) showEmpty(t("room.heat.building"));
      else if (!settled) showEmpty(t("room.heat.loading"));
      else if (anyFailed) showEmpty(t("room.heat.serviceError"));
      else if (anyProfile) {
        showEmpty(
          target?.kind === "team"
            ? t("panel.heatTeamNoData")
            : t("room.heat.noPhaseData", { phase, side: side.toUpperCase() }),
        );
      } else showEmpty(t("room.heat.noData"));
      return false;
    }
    emptyEl.hidden = true;

    const layers: HeatLayer[] = [{ grid: summed, ramp: side }];
    const radarPayload = radar;
    const sequence = ++paintSequence;
    const isCurrent = () => !destroyed && token === renderToken && sequence === paintSequence;
    paintChain = paintChain.then(async () => {
      if (!isCurrent()) return;
      const ok = await paintHeatmap(canvas, map, radarPayload, layers);
      if (!ok && isCurrent()) showEmpty(t("room.heat.radarFailed"));
    });
    return true;
  }

  async function render(): Promise<void> {
    if (destroyed || !activated) return;
    const token = ++renderToken;
    progressEl.hidden = true;

    const unsupported = unsupportedMapDisplay();
    if (unsupported) {
      capEl.hidden = true;
      showEmpty(t("panel.heatUnsupportedMap", { map: unsupported }));
      return;
    }
    const ids = targetIds();
    if (ids.length === 0) {
      capEl.hidden = true;
      showEmpty(t("panel.heatPickPrompt"));
      return;
    }
    const map = await resolveMapName();
    if (destroyed || token !== renderToken) return;
    if (!map) {
      capEl.hidden = true;
      showEmpty(t(mapsFailed ? "room.heat.mapsError" : "room.heat.noData"));
      return;
    }
    const missing = ids.filter((id) => !cache.has(profileKey(id, map)));
    if (missing.length > 0) {
      if (!paintFromCache(token, ids, map)) showEmpty(t("room.heat.loading"));
      if (ids.length > 1) showProgress(ids.length - missing.length, ids.length);
      let done = ids.length - missing.length;
      await Promise.all(
        missing.map(async (id) => {
          await fetchProfile(id, map);
          if (destroyed || token !== renderToken) return;
          done++;
          if (ids.length > 1) showProgress(done, ids.length);
          paintFromCache(token, ids, map);
        }),
      );
      if (destroyed || token !== renderToken) return;
      progressEl.hidden = true;
    }
    paintFromCache(token, ids, map);
  }

  return {
    el,
    setTeamNames(names): void {
      if (destroyed) return;
      teamNames = { faction1: names.faction1 ?? null, faction2: names.faction2 ?? null };
      refreshTeamButtons();
      if (target?.kind === "team") void render();
    },
    setRoster(players): void {
      if (destroyed) return;
      roster = players.slice();
      refreshTeamButtons();
      if (prevTarget?.kind === "player") {
        const prevId = prevTarget.playerId;
        if (!roster.some((p) => p.player_id === prevId)) prevTarget = null;
      }
      if (target?.kind === "player") {
        const pid = target.playerId;
        if (!roster.some((p) => p.player_id === pid)) {
          setTarget(null);
          prevTarget = null;
        }
      } else if (target?.kind === "team") {
        void render();
      }
    },
    setRoomMap(mapId): void {
      if (destroyed || mapId === roomMapId) return;
      roomMapId = mapId;
      mapName = null;
      mapPromise = null;
      refreshTeamButtons();
      refreshControls();
      void render();
    },
    activate(): void {
      if (destroyed) return;
      activated = true;
      void render();
    },
    deactivate(): void {
      activated = false;
    },
    showPlayer(playerId, nickname): void {
      if (destroyed) return;
      setTarget({ kind: "player", playerId, nickname });
    },
    noteSelection(playerId, nickname): void {
      if (destroyed) return;
      if (target?.kind === "team") prevTarget = { kind: "player", playerId, nickname };
    },
    destroy(): void {
      destroyed = true;
      renderToken++;
      el.remove();
    },
  };
}

export const HEATMAP_VIEW_CSS = `
.heat { display:none; flex-direction:column; gap:10px; padding:10px 12px 12px; }
.wrap[data-mode="heat"] .heat { display:flex; }

.heat-teams { display:flex; gap:6px; }
.heat-team { all:unset; flex:1; min-width:0; cursor:pointer; text-align:center;
  padding:8px; border-radius:4px; background:var(--surface);
  color:var(--body); font-size:12px; line-height:16px; font-weight:700;
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
  transition:background-color .14s, color .14s; }
.heat-team:hover { color:var(--ink); background:var(--hover); }
.heat-team.on { background:var(--accent); color:var(--ink); }
.heat-team.on:focus-visible { outline-color:var(--ink); }


.heat-team[disabled], .heat .seg button[disabled] { opacity:.38; pointer-events:none; }
.heat.heat-off .seg-thumb { opacity:.38; }


.heat-ctrls { display:grid; grid-template-columns:max-content minmax(0, 1fr);
  align-items:center; gap:8px 10px; }
.heat .ctrl-row { display:contents; }
.heat .ctrl-label { font-size:11px; line-height:14px; white-space:nowrap;
  text-transform:uppercase; color:var(--muted); font-weight:700; }
.heat .seg { position:relative; display:flex; padding:2px; min-width:0;
  background:var(--surface); border-radius:6px; }
.heat .seg button { all:unset; flex:1; min-width:0; text-align:center; padding:7px 2px;
  color:var(--muted); font-size:11px; line-height:14px; font-weight:700; border-radius:4px;
  text-transform:uppercase; cursor:pointer; position:relative; z-index:1; transition:color .14s; }
.heat .seg button:hover, .heat .seg button.on { color:var(--ink); }
.heat .seg button.on:focus-visible { outline-color:var(--ink); }
.heat .seg-thumb { position:absolute; top:2px; bottom:2px; left:2px;
  width:calc((100% - 4px) / var(--n,2)); border-radius:4px; background:var(--accent);
  transform:translateX(calc(var(--idx,0) * 100%)); pointer-events:none;
  transition:transform 180ms ease-out, background-color 140ms; }
.heat .seg.side-ct .seg-thumb { background:#226ca8; }
@container (max-width:320px) {
  .heat { padding:8px; }
  .heat-ctrls { grid-template-columns:minmax(0,1fr); row-gap:5px; }
  .heat-team { padding-inline:5px; font-size:11px; }
}


.heat-view { position:relative; min-width:0; padding:6px; background:#060606;
  border:1px solid var(--line); border-radius:8px; }
.heat-view:has(.heat-empty[hidden]) { aspect-ratio:1; }
.heat-view canvas { position:absolute; inset:6px; display:block;
  width:calc(100% - 12px); height:calc(100% - 12px); border-radius:4px;
  opacity:0; transition:opacity 280ms ease; }
.heat-view canvas.painted { opacity:1; }

.heat-view .heat-ghost { display:block; position:absolute; inset:6px;
  width:calc(100% - 12px); height:calc(100% - 12px); border-radius:4px;
  opacity:1; transition:opacity 280ms ease; pointer-events:none; }
.heat-view .heat-ghost.fade { opacity:0; }
.heat-empty { position:relative; text-align:center; text-wrap:balance; overflow-wrap:anywhere;
  padding:10px; font-size:12px; line-height:1.5; color:var(--muted); background:#060606; }
.heat-empty[hidden] { display:none; }


.heat-cap { display:flex; flex-direction:column; gap:2px; align-items:center;
  text-align:center; }
.heat-cap[hidden] { display:none; }
.heat-cap-main { font-size:11.5px; font-weight:700; color:#d6d6d6;
  max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.heat-cap-sub { font-size:10.5px; color:var(--muted); }
.heat-cap-sub[hidden] { display:none; }

.heat-cap-build { font-size:11px; font-weight:600; color:#7cc0ff; }
.heat-cap-build[hidden] { display:none; }
@media (prefers-reduced-motion:reduce) {
  .heat .seg-thumb, .heat-view canvas, .heat-view .heat-ghost, .heat .seg button { transition:none; }
}
.heat-progress { font-size:10.5px; color:var(--muted); text-align:center; }
.heat-progress[hidden] { display:none; }
`;

import type {
  GridPayload,
  PlayerMapProfileResponse,
  PublicMapsListResponse,
} from "../../shared/api-types";
import { BETA_MAPS, SETTINGS_STORAGE_KEY } from "../../shared/constants";
import { sendMessage } from "../../shared/messaging";
import { t } from "../../shared/i18n";
import {
  readProfilePresentation,
  profileProgressLine,
  pendingPlaceholderText,
} from "../../shared/profile-status";
import { attachSoonTip } from "../shared/soon-tip";
import { decodeGrid } from "../../render/grid-decoder";
import { renderHeatmap } from "../../render/heatmap-canvas";
import { renderPlayerCard } from "../../render/player-card";
import { createReplayEmbed, type ReplayEmbed } from "../shared/replay-embed";
import { loadRadarImage } from "../../render/radar-loader";
import { escapeHtml, escapeAttr, safeAvatarUrl } from "../../shared/sanitize";
import { humanizeError } from "../../shared/humanize-error";
import { mountOverlayShell, type OverlayShell, type OverlayShellConfig } from "../shared/overlay-shell";
import {
  cachedProfile,
  fetchPlayerSeason,
  fetchSeasons,
  isRateLimited,
  msUntilFamilyFree,
  SEASON_LOOKBACK_GAP_MS,
  type SeasonInfo,
} from "../room/faceit-internal-api";
import {
  activeSeason,
  buildSeasonEloView,
  earlierSeasons,
  summarizePrevSeason,
  type PrevSeasonLookup,
  type SeasonEloView,
} from "./season-elo";

interface FaceitPlayerInfo {
  player_id: string;
  nickname: string;
  avatar?: string;
  country?: string;
  level?: number;
  elo?: number;
}

type PhaseFamily = "opening" | "mid" | "late";

type Side = "ct" | "t";

type SideChoice = Side | "both";
const SIDE_CHOICES: SideChoice[] = ["ct", "t", "both"];

function sideButtonLabel(side: SideChoice): string {
  return side === "both" ? t("controls.bothShort") : side.toUpperCase();
}

function sideLabel(side: SideChoice): string {
  return side === "both" ? "CT+T" : side.toUpperCase();
}

async function readDefaultSide(): Promise<SideChoice> {
  try {
    const got = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    const settings = got[SETTINGS_STORAGE_KEY] as { profileDefaultSide?: unknown } | undefined;
    const side = settings?.profileDefaultSide;
    return side === "ct" || side === "t" ? side : "both";
  } catch {
    return "both";
  }
}

interface ProfileOverlayState {
  shell: OverlayShell;
  nickname: string;
  player: FaceitPlayerInfo | null;
  maps: PublicMapsListResponse | null;
  selectedMap: string | null;
  profile: PlayerMapProfileResponse | null;
  phaseFamily: PhaseFamily;
  side: SideChoice;
  replayEmbed: ReplayEmbed | null;
  seasonView: SeasonEloView | null;
  destroyed: boolean;
}

export async function mountProfileOverlay(
  nickname: string,
  shellConfig: OverlayShellConfig = {},
): Promise<OverlayShell> {
  const shell = mountOverlayShell(shellConfig);
  const state: ProfileOverlayState = {
    shell,
    nickname,
    player: null,
    maps: null,
    selectedMap: null,
    profile: null,
    phaseFamily: "opening",
    side: await readDefaultSide(),
    replayEmbed: null,
    seasonView: null,
    destroyed: false,
  };

  const destroyObserver = new MutationObserver(() => {
    if (!document.body.contains(shell.host)) {
      state.destroyed = true;
      dropReplayEmbed(state);
      destroyObserver.disconnect();
    }
  });
  destroyObserver.observe(document.body, { childList: true, subtree: false });
  shell.setStatus("neutral", t("status.loading"));
  // The profile header can use cached FACEIT data. The map below always uses sample data.
  state.player = (await cachedProfile(nickname)) ?? { nickname, player_id: "" };
  if (state.destroyed) return shell;
  void loadSeasonElo(state);
  renderIdentity(state);
  appendSkeleton(state);
  shell.setStatus("neutral", t("status.maps"));
  try {
    const maps = await sendMessage({ kind: "list_maps" });
    if (state.destroyed) return shell;
    if (!maps.ok) {
      renderErrorState(state, t("profile.err.serviceTitle"), humanizeError(maps.error));
      shell.setStatus("err", t("status.noConnection"));
      return shell;
    }
    state.maps = maps.data;
  } catch (e) {
    renderErrorState(state, t("profile.err.serviceTitle"), humanizeError(e));
    shell.setStatus("err", t("status.noConnection"));
    return shell;
  }
  shell.setStatus("warn", "DEMO");
  renderMain(state);

  const lastMapKey = `prefire_last_map_${state.player?.player_id || state.nickname}`;
  let chosenMap: string | undefined;
  try {
    const remembered = await chrome.storage.local.get(lastMapKey);
    const last = remembered?.[lastMapKey] as string | undefined;
    if (
      last &&
      BETA_MAPS.has(last.toLowerCase()) &&
      state.maps?.maps.some((m) => m.name === last && m.has_radar)
    ) {
      chosenMap = last;
    }
  } catch {}
  if (!chosenMap) {
    chosenMap = state.maps?.maps.find((m) => m.has_radar && BETA_MAPS.has(m.name.toLowerCase()))?.name;
  }
  if (chosenMap) {
    void selectMap(state, chosenMap);
  }
  return shell;
}

function clearBody(state: ProfileOverlayState): void {
  state.shell.body.innerHTML = "";
}

function dropReplayEmbed(state: ProfileOverlayState): void {
  state.replayEmbed?.destroy();
  state.replayEmbed = null;
}

function renderIdentity(state: ProfileOverlayState): void {
  clearBody(state);

  const id = document.createElement("div");
  id.className = "id-card";

  const p = state.player;
  const initials = escapeHtml((p?.nickname || state.nickname).slice(0, 2));
  const lvlBadge = p?.level ? `<span class="lvl-badge">${p.level}</span>` : "";
  const eloPill = p?.elo ? `<span class="elo">${p.elo} ELO</span>` : "";
  const country = p?.country ? `· ${escapeHtml(p.country.toUpperCase())}` : "";
  const avatarUrl = safeAvatarUrl(p?.avatar);
  const avatarStyle = avatarUrl
    ? `style="background-image:url('${escapeAttr(avatarUrl)}');background-color:transparent;color:transparent"`
    : "";
  id.innerHTML = `
    <div class="id-avatar" ${avatarStyle}>${initials}${lvlBadge}</div>
    <div class="id-meta">
      <div class="id-name">${escapeHtml(p?.nickname || state.nickname)}</div>
      <div class="id-sub">
        ${eloPill}
        <span>${country}</span>
      </div>
    </div>
  `;
  state.shell.body.appendChild(id);
  paintSeasonBadge(state);
}

async function readSeasonPeakEnabled(): Promise<boolean> {
  try {
    const got = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    const settings = got[SETTINGS_STORAGE_KEY] as { seasonPeakEnabled?: unknown } | undefined;
    return settings?.seasonPeakEnabled !== false;
  } catch (e) {
    console.warn("[prefire] season peak setting unreadable, assuming on:", e);
    return true;
  }
}

function prevCaption(view: { prevUnknown: boolean; prevScanned: number }): string {
  if (view.prevUnknown) {
    return `<span class="season-prev">${escapeHtml(t("profile.season.prevUnavailable"))}</span>`;
  }
  if (view.prevScanned === 0) return "";
  return `<span class="season-prev">${escapeHtml(t("profile.season.prevUnknown", { n: view.prevScanned }))}</span>`;
}

function formatDelta(drop: number): string {
  return `\u2212${Math.abs(drop)}`;
}

function seasonBadgeHtml(view: SeasonEloView | null): string {
  if (!view) return "";
  if (view.kind === "calibrating") {
    const counted = view.played !== null;
    const pill =
      `<span class="season calibrating" title="${escapeAttr(
        counted
          ? t("profile.season.calibratingTitle", {
              n: view.seasonNumber,
              played: view.played ?? 0,
              required: view.required,
            })
          : t("profile.season.calibratingTitleNoCount", { n: view.seasonNumber }),
      )}">` +
      `${escapeHtml(
        counted
          ? t("profile.season.calibrating", {
              played: view.played ?? 0,
              required: view.required,
            })
          : t("profile.season.calibratingNoCount"),
      )}</span>`;

    const prev = view.prev
      ? `<span class="season-prev" title="${escapeAttr(
          t("profile.season.prevTitle", {
            n: view.prev.number,
            final: view.prev.final,
            peak: view.prev.peak,
          }),
        )}">${escapeHtml(t("profile.season.prev", { n: view.prev.number, peak: view.prev.peak }))}</span>`
      : prevCaption(view);
    return pill + prev;
  }
  if (view.atPeak) {
    return (
      `<span class="season at-peak" title="${escapeAttr(t("profile.season.atPeakTitle", { n: view.seasonNumber, peak: view.peak }))}">` +
      `${escapeHtml(t("profile.season.atPeak", { peak: view.peak }))}</span>`
    );
  }
  return (
    `<span class="season" title="${escapeAttr(
      t("profile.season.dropTitle", {
        n: view.seasonNumber,
        peak: view.peak,
        current: view.current,
        delta: formatDelta(view.drop),
      }),
    )}">` +
    `${escapeHtml(t("profile.season.drop", { n: view.seasonNumber, peak: view.peak }))}` +
    `<span class="delta">${escapeHtml(formatDelta(view.drop))}</span></span>`
  );
}

function paintSeasonBadge(state: ProfileOverlayState): void {
  const sub = state.shell.body.querySelector(".id-sub");
  if (!sub) return;
  const view = state.seasonView;
  paintSeasonGroup(sub, view ? JSON.stringify(view) : "", seasonBadgeHtml(view));
}

function paintSeasonGroup(sub: Element, sig: string, html: string): void {
  const existing = sub.querySelector<HTMLElement>('[data-season="badge"]');
  if ((existing?.dataset.sig ?? "") === sig) return;
  existing?.remove();
  if (!html) return;
  const box = document.createElement("span");
  box.className = "season-group";
  box.dataset.season = "badge";
  box.dataset.sig = sig;
  box.innerHTML = html;

  const after = sub.querySelector(".elo");
  if (after) after.insertAdjacentElement("afterend", box);
  else sub.insertAdjacentElement("afterbegin", box);
}

const PREV_SEASON_LOOKBACK = 3;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function findLastPlayedSeason(
  state: ProfileOverlayState,
  playerId: string,
  candidates: readonly SeasonInfo[],
): Promise<PrevSeasonLookup | null> {
  const recentSeasons = candidates.slice(0, PREV_SEASON_LOOKBACK);
  let scanned = 0;
  for (const info of recentSeasons) {
    if (state.destroyed || isRateLimited("match-rounds")) break;
    const waitMs = msUntilFamilyFree("match-rounds", SEASON_LOOKBACK_GAP_MS);
    if (waitMs > 0) await sleep(waitMs);
    if (state.destroyed) return null;
    const data = await fetchPlayerSeason(playerId, info.seasonId);
    if (state.destroyed) return null;
    if (data === null) break;
    if (data.eloHistory === null) break;
    if (data.eloHistory.length === 0 && data.matches !== 0) break;
    scanned++;

    const summary = summarizePrevSeason(info, data);
    if (summary) return { summary, scanned };
  }
  // Only a completed search can confirm that no previous rating is available.
  return scanned === recentSeasons.length ? { summary: null, scanned } : null;
}

async function loadSeasonElo(state: ProfileOverlayState): Promise<void> {
  const playerId = state.player?.player_id;
  if (!playerId) return;
  if (!(await readSeasonPeakEnabled())) return;
  if (state.destroyed) return;
  try {
    const seasons = await fetchSeasons();
    if (state.destroyed || !seasons) return;
    const active = activeSeason(seasons);
    if (!active) return;
    const activeData = await fetchPlayerSeason(playerId, active.seasonId);
    if (state.destroyed || !activeData) return;
    let prev: PrevSeasonLookup | null = { summary: null, scanned: 0 };
    if (activeData.isCalibrating) {
      prev = await findLastPlayedSeason(state, playerId, earlierSeasons(seasons, active));
      if (state.destroyed) return;
    }
    state.seasonView = buildSeasonEloView({
      activeInfo: active,
      activeData,
      prev,
      liveElo: state.player?.elo ?? null,
    });
  } catch (e) {
    console.warn("[prefire] season elo fetch failed:", e);
    return;
  }
  try {
    if (state.seasonView) paintSeasonBadge(state);
  } catch (e) {
    console.warn("[prefire] season badge render failed:", e);
  }
}

function appendSkeleton(state: ProfileOverlayState): void {
  const skel = document.createElement("div");
  skel.style.display = "flex";
  skel.style.flexDirection = "column";
  skel.style.gap = "10px";
  skel.innerHTML = `
    <div class="skel" style="height:34px"></div>
    <div class="skel" style="height:74px"></div>
    <div class="skel" style="height:70px"></div>
    <div class="skel" style="aspect-ratio:1/1"></div>
  `;
  state.shell.body.appendChild(skel);
}

function renderMain(state: ProfileOverlayState): void {
  renderIdentity(state);

  const tabs = document.createElement("div");
  tabs.className = "map-tabs";

  const sortedMaps = [...(state.maps?.maps ?? [])].sort(
    (a, b) => Number(BETA_MAPS.has(b.name.toLowerCase())) - Number(BETA_MAPS.has(a.name.toLowerCase())),
  );
  for (const m of sortedMaps) {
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
      if (!inBeta || !m.has_radar) return;
      void selectMap(state, m.name);
    });
    tabs.appendChild(btn);
  }
  state.shell.body.appendChild(tabs);

  const phaseRow = document.createElement("div");
  phaseRow.className = "ctrl-row";
  phaseRow.innerHTML = `<span class="ctrl-label">${escapeHtml(t("controls.phase"))}</span>`;

  const phaseSeg = document.createElement("div");
  phaseSeg.className = "seg";
  for (const family of ["opening", "mid", "late"] as PhaseFamily[]) {
    const b = document.createElement("button");
    b.textContent = family;
    if (state.phaseFamily === family) b.classList.add("on");
    b.addEventListener("click", () => {
      state.phaseFamily = family;
      refreshControls(state);
      renderHeatmapForState(state);
    });
    phaseSeg.appendChild(b);
  }
  phaseRow.appendChild(phaseSeg);
  state.shell.body.appendChild(phaseRow);

  const sideRow = document.createElement("div");
  sideRow.className = "ctrl-row";
  sideRow.innerHTML = `<span class="ctrl-label">${escapeHtml(t("controls.side"))}</span>`;

  const sideSeg = document.createElement("div");
  sideSeg.className = `seg side-${state.side}`;
  sideSeg.dataset.seg = "side";
  for (const s of SIDE_CHOICES) {
    const b = document.createElement("button");
    b.textContent = sideButtonLabel(s);
    b.dataset.side = s;
    if (state.side === s) b.classList.add("on");
    b.addEventListener("click", () => {
      state.side = s;
      refreshControls(state);
      renderHeatmapForState(state);
    });
    sideSeg.appendChild(b);
  }
  sideRow.appendChild(sideSeg);
  state.shell.body.appendChild(sideRow);

  const content = document.createElement("div");
  content.className = "content-area";
  content.style.display = "flex";
  content.style.flexDirection = "column";
  content.style.gap = "12px";
  state.shell.body.appendChild(content);
  if (!state.selectedMap) {
    const hint = document.createElement("div");
    hint.className = "empty-state";
    hint.innerHTML = `
      <div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg></div>
      <h4>${escapeHtml(t("profile.pickMapTitle"))}</h4>
      <p>${escapeHtml(t("profile.pickMapBody"))}</p>
    `;
    content.appendChild(hint);
  }
}

function refreshControls(state: ProfileOverlayState): void {
  const body = state.shell.body;
  body.querySelectorAll<HTMLDivElement>(".seg").forEach((seg) => {
    seg.classList.remove("side-ct", "side-t", "side-both");
    if (seg.dataset.seg === "side") {
      seg.classList.add(`side-${state.side}`);
    }
  });
  body.querySelectorAll<HTMLButtonElement>(".seg button").forEach((b) => {
    const txt = b.textContent?.trim().toLowerCase();
    const isPhase = txt === state.phaseFamily;
    const isSide = b.dataset.side != null && b.dataset.side === state.side;
    b.classList.toggle("on", isPhase || isSide);
  });
  body.querySelectorAll<HTMLButtonElement>(".map-tab").forEach((tab) => {
    tab.classList.toggle("active", tab.textContent === state.selectedMap);
  });
}

async function selectMap(state: ProfileOverlayState, mapName: string): Promise<void> {
  if (!state.player) return;
  state.selectedMap = mapName;
  refreshControls(state);
  try {
    const lastMapKey = `prefire_last_map_${state.player.player_id || state.nickname}`;
    await chrome.storage.local.set({ [lastMapKey]: mapName });
  } catch {}
  const content = ensureContent(state);
  dropReplayEmbed(state);
  content.innerHTML = `
    <div class="skel" style="height:74px"></div>
    <div class="skel" style="height:70px"></div>
    <div class="skel" style="aspect-ratio:1/1"></div>
  `;
  state.shell.setStatus("neutral", t("status.loading"));
  try {
    const res = await sendMessage({
      kind: "get_player_profile",
      map_name: mapName,
    });
    if (state.destroyed || state.selectedMap !== mapName) return;
    if (!res.ok) {
      dropReplayEmbed(state);
      content.innerHTML = "";
      if (res.error === "PROFILE_NOT_FOUND") {
        renderEmptyMapState(state, content, mapName);
      } else {
        content.appendChild(makeErrorState(t("profile.err.loadFailedTitle"), humanizeError(res.error)));
        state.shell.setStatus("err", t("status.error"));
      }
      return;
    }
    state.profile = res.data;
    dropReplayEmbed(state);
    content.innerHTML = "";

    const pres = readProfilePresentation(res.data);
    const hasHeatmap = !!res.data.radar;
    if (!pres.hasFeatures && !hasHeatmap) {
      if (pres.status === "empty") {
        renderEmptyMapState(state, content, mapName);
      } else {
        content.appendChild(
          makeBuildingState(t("common.profileBuilding"), pendingPlaceholderText(pres.pending)),
        );
        state.shell.setStatus("warn", t("status.building"));
      }
      return;
    }
    state.shell.setStatus("warn", "DEMO");

    const mark = document.createElement("strong");
    mark.className = "build-chip";
    mark.textContent = "DEMO · " + t("demo.sample");
    content.appendChild(mark);
    if (pres.hasFeatures) {
      content.appendChild(renderPlayerCard(res.data));
    }
    const progress = profileProgressLine(pres);
    if (progress) {
      const chip = document.createElement("div");
      chip.className = "build-chip";
      chip.textContent = progress;
      content.appendChild(chip);
    }
    if (res.data.radar) {
      const card = document.createElement("div");
      card.className = "heatmap-card";
      card.innerHTML = `
        <div class="heatmap-head">
          <h4>DEMO · ${state.phaseFamily} · ${escapeHtml(mapName)} · ${sideLabel(state.side)}</h4>
          <div class="right"></div>
        </div>
        <div class="heatmap-canvas-wrap"><canvas></canvas></div>
      `;
      content.appendChild(card);
      await renderHeatmapForState(state);
    }
    if (!state.destroyed && state.selectedMap === mapName) {
      dropReplayEmbed(state);
      state.replayEmbed = createReplayEmbed();
      content.appendChild(state.replayEmbed.el);
    }
  } catch (e) {
    if (state.destroyed || state.selectedMap !== mapName) return;
    dropReplayEmbed(state);
    content.innerHTML = "";
    content.appendChild(makeErrorState(t("common.loadError"), humanizeError(e)));
    state.shell.setStatus("err", t("status.error"));
  }
}

function ensureContent(state: ProfileOverlayState): HTMLDivElement {
  let content = state.shell.body.querySelector<HTMLDivElement>(".content-area");
  if (!content) {
    content = document.createElement("div");
    content.className = "content-area";
    content.style.display = "flex";
    content.style.flexDirection = "column";
    content.style.gap = "12px";
    state.shell.body.appendChild(content);
  }
  return content;
}

async function renderHeatmapForState(state: ProfileOverlayState): Promise<void> {
  if (!state.profile || !state.profile.radar || !state.selectedMap) return;
  const head = state.shell.body.querySelector<HTMLHeadingElement>(".heatmap-card .heatmap-head h4");
  if (head) {
    head.textContent = `DEMO · ${state.phaseFamily} · ${state.selectedMap} · ${sideLabel(state.side)}`;
  }
  const canvas = state.shell.body.querySelector<HTMLCanvasElement>(".heatmap-card canvas");
  if (!canvas) return;
  const radar = state.profile.radar;
  const grids = state.profile.decoded_grids;
  const gridOf = (side: Side) => grids?.[`${state.phaseFamily}_grid_${side}`];
  let passes: Array<{
    payload: GridPayload;
    ramp: Side;
  }>;

  let label: string;
  if (state.side === "both") {
    passes = [];
    for (const side of ["ct", "t"] as const) {
      const payload = gridOf(side);
      if (payload) passes.push({ payload, ramp: side });
    }
    if (passes.length === 0) return;
    label = passes.map((p) => p.ramp.toUpperCase()).join("+");
  } else {
    const grid = gridOf(state.side);
    // If only one layer exists, the heading and color must describe the layer we draw.
    const otherSide: Side = state.side === "ct" ? "t" : "ct";
    const payload = grid ?? gridOf(otherSide) ?? null;
    if (!payload) return;
    const effectiveSide: Side = grid ? state.side : otherSide;
    passes = [{ payload, ramp: effectiveSide }];
    label = `${effectiveSide.toUpperCase()}${grid ? "" : t("profile.otherSideSuffix")}`;
  }
  if (head) {
    head.textContent = `DEMO · ${state.phaseFamily} · ${state.selectedMap} · ${label}`;
  }
  canvas.width = radar.width;
  canvas.height = radar.height;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  try {
    const img = await loadRadarImage(state.selectedMap);
    if (state.destroyed) return;
    ctx.drawImage(img, 0, 0, radar.width, radar.height);
    for (const pass of passes) {
      renderHeatmap(ctx, decodeGrid(pass.payload), {
        width: radar.width,
        height: radar.height,
        colorRamp: pass.ramp,
        alpha: passes.length > 1 ? 0.5 : undefined,
      });
    }
    canvas.classList.add("painted");
  } catch (e) {
    console.warn("[prefire] heatmap render failed:", e);
  }
}

function makeEmptyState(title: string, body: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "empty-state";
  el.innerHTML = `
    <div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg></div>
    <h4>${escapeHtml(title)}</h4>
    <p>${escapeHtml(body)}</p>
  `;
  return el;
}

function renderEmptyMapState(state: ProfileOverlayState, content: HTMLElement, mapName: string): void {
  const empty = makeEmptyState(
    t("profile.noMapDataTitle"),
    t("profile.noMapDataBody", { map: mapName }),
  );
  const other =
    state.maps?.maps.filter(
      (m) => m.has_radar && BETA_MAPS.has(m.name.toLowerCase()) && m.name !== mapName,
    ) ?? [];
  if (other.length > 0) {
    const actions = document.createElement("div");
    actions.className = "actions";
    for (const m of other.slice(0, 4)) {
      const b = document.createElement("button");
      b.className = "btn";
      b.textContent = m.name;
      b.addEventListener("click", () => void selectMap(state, m.name));
      actions.appendChild(b);
    }
    empty.appendChild(actions);
  }
  content.appendChild(empty);
  state.shell.setStatus("warn", t("status.noData"));
}

function makeBuildingState(title: string, body: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "empty-state building";
  el.innerHTML = `
    <div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></div>
    <h4>${escapeHtml(title)}</h4>
    <p>${escapeHtml(body)}</p>
  `;
  return el;
}

function makeErrorState(title: string, body: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "empty-state error";
  el.innerHTML = `
    <div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
    <h4>${escapeHtml(title)}</h4>
    <p>${escapeHtml(body)}</p>
  `;
  return el;
}

function renderErrorState(state: ProfileOverlayState, title: string, body: string): void {
  renderIdentity(state);

  const wrap = document.createElement("div");
  wrap.appendChild(makeErrorState(title, body));
  state.shell.body.appendChild(wrap);
}

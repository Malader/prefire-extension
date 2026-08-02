import type {
  GridPayload,
  PlayerMapProfileResponse,
  PublicMapsListResponse,
} from "../../shared/api-types";
import {
  BETA_MAPS,
  SETTINGS_STORAGE_KEY,
  SUPPORTED_PHASES,
} from "../../shared/constants";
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
import { resolveBackendUrl } from "../../render/replay-launcher";
import { createReplayEmbed, type ReplayEmbed } from "../shared/replay-embed";
import { loadRadarImage } from "../../render/radar-loader";
import { escapeHtml, escapeAttr, safeAvatarUrl } from "../../shared/sanitize";
import { humanizeError } from "../../shared/humanize-error";
import {
  mountOverlayShell,
  type OverlayShell,
  type OverlayShellConfig,
} from "../shared/overlay-shell";
import { track } from "../shared/track";

interface FaceitPlayerInfo {
  player_id: string;
  nickname: string;
  avatar?: string;
  country?: string;
  level?: number;
  elo?: number;
  verified?: boolean;
}

type PhaseFamily = "opening" | "mid" | "late";
/** A single grid side (matches the `${family}_grid_${side}` API keys). */
type Side = "ct" | "t";
/** What the side segment offers: one side, or both layers on one canvas. */
type SideChoice = Side | "both";

const SIDE_CHOICES: SideChoice[] = ["ct", "t", "both"];

/** Segment-button caption of a side choice. */
function sideButtonLabel(side: SideChoice): string {
  // CT and T are jargon and stay as they are; "both sides" is localised, as in
  // the settings.
  return side === "both" ? t("controls.bothShort") : side.toUpperCase();
}

/** Heatmap-heading label of a side choice ("both" renders CT+T on one canvas). */
function sideLabel(side: SideChoice): string {
  return side === "both" ? "CT+T" : side.toUpperCase();
}

/**
 * «Default side» (options → profileDefaultSide): which side segment the
 * overlay starts on. Read straight from chrome.storage.local (no service
 * worker round-trip); missing/unreadable blob falls back to the advertised
 * default, both.
 */
async function readDefaultSide(): Promise<SideChoice> {
  try {
    const got = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    const blob = got?.[SETTINGS_STORAGE_KEY];
    const v =
      blob && typeof blob === "object"
        ? (blob as { profileDefaultSide?: unknown }).profileDefaultSide
        : undefined;
    return v === "ct" || v === "t" || v === "both" ? v : "both";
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
  /** The live embedded tactical-map viewer. It holds a window listener and a
   * timer, so it must be torn down through destroy(), never by clearing
   * innerHTML. */
  replayEmbed: ReplayEmbed | null;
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

  // ─── Resolve FACEIT player ───
  try {
    const lookup = await sendMessage<FaceitPlayerInfo | null>({
      kind: "get_player_id_by_nickname",
      nickname,
    });
    if (state.destroyed) return shell;
    if (!lookup.ok) {
      renderErrorState(state, t("profile.err.faceitLoad"), humanizeError(lookup.error));
      shell.setStatus("err", "FACEIT");
      return shell;
    }
    if (!lookup.data) {
      renderErrorState(
        state,
        t("profile.err.playerNotFoundTitle"),
        t("profile.err.playerNotFoundBody"),
      );
      shell.setStatus("err", t("status.noData"));
      return shell;
    }
    state.player = lookup.data;
  } catch (e) {
    renderErrorState(state, t("profile.err.faceitLoad"), humanizeError(e));
    shell.setStatus("err", "FACEIT");
    return shell;
  }

  // ─── Render identity card immediately while map list loads ───
  renderIdentity(state);
  appendSkeleton(state);
  shell.setStatus("neutral", t("status.maps"));

  // ─── Fetch maps list ───
  try {
    const maps = await sendMessage<PublicMapsListResponse>({ kind: "list_maps" });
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

  shell.setStatus("ok", "live");
  renderMain(state);
  track("profile_overlay_shown");

  // Restore last-viewed map for this player if available; else pick the first
  // map with radar.
  const lastMapKey = `prefire_last_map_${state.player?.player_id ?? state.nickname}`;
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
  } catch {
    /* ignore */
  }
  if (!chosenMap) {
    chosenMap = state.maps?.maps.find(
      (m) => m.has_radar && BETA_MAPS.has(m.name.toLowerCase()),
    )?.name;
  }
  if (chosenMap) {
    void selectMap(state, chosenMap);
  }

  return shell;
}

// ─── Builders ────────────────────────────────────────────

function clearBody(state: ProfileOverlayState): void {
  state.shell.body.innerHTML = "";
}

/** Tear down the live tactical-map embed. Clearing innerHTML would remove it
 *  from the DOM but leave its window listener and timer running. */
function dropReplayEmbed(state: ProfileOverlayState): void {
  state.replayEmbed?.destroy();
  state.replayEmbed = null;
}

function renderIdentity(state: ProfileOverlayState): void {
  clearBody(state);
  const id = document.createElement("div");
  id.className = "id-card";
  const p = state.player;
  // nickname/country are attacker-controlled FACEIT API strings, escape before
  // they reach innerHTML (level/elo are typed numbers and safe).
  const initials = escapeHtml((p?.nickname || state.nickname).slice(0, 2));
  const lvlBadge = p?.level ? `<span class="lvl-badge">${p.level}</span>` : "";
  const eloPill = p?.elo ? `<span class="elo">${p.elo} ELO</span>` : "";
  const country = p?.country ? `· ${escapeHtml(p.country.toUpperCase())}` : "";
  const verified = p?.verified ? `<span class="verified">✓</span>` : "";
  const avatarUrl = safeAvatarUrl(p?.avatar);
  const avatarStyle = avatarUrl
    ? `style="background-image:url('${escapeAttr(avatarUrl)}');background-color:transparent;color:transparent"`
    : "";

  id.innerHTML = `
    <div class="id-avatar" ${avatarStyle}>${initials}${lvlBadge}</div>
    <div class="id-meta">
      <div class="id-name">${escapeHtml(p?.nickname || state.nickname)}${verified}</div>
      <div class="id-sub">
        ${eloPill}
        <span>${country}</span>
      </div>
    </div>
  `;
  state.shell.body.appendChild(id);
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

  // Map tabs: beta maps first, the rest marked as coming later via a tooltip.
  const tabs = document.createElement("div");
  tabs.className = "map-tabs";
  const sortedMaps = [...(state.maps?.maps ?? [])].sort(
    (a, b) =>
      Number(BETA_MAPS.has(b.name.toLowerCase())) -
      Number(BETA_MAPS.has(a.name.toLowerCase())),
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

  // Phase + side controls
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
  // Marker so refreshControls finds the side segment without matching the
  // (now localised) label text.
  sideSeg.dataset.seg = "side";
  for (const s of SIDE_CHOICES) {
    const b = document.createElement("button");
    b.textContent = sideButtonLabel(s);
    // refreshControls matches side buttons on this marker (not on text,
    // the caption "BOTH" differs from the heading label "CT+T").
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

  // Content area placeholder, selectMap fills it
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
  // Persist last-viewed map for this player so we land on it next time.
  try {
    const lastMapKey = `prefire_last_map_${state.player.player_id}`;
    await chrome.storage.local.set({ [lastMapKey]: mapName });
  } catch {
    /* ignore */
  }
  const content = ensureContent(state);
  dropReplayEmbed(state);
  content.innerHTML = `
    <div class="skel" style="height:74px"></div>
    <div class="skel" style="height:70px"></div>
    <div class="skel" style="aspect-ratio:1/1"></div>
  `;
  state.shell.setStatus("neutral", t("status.loading"));
  try {
    const res = await sendMessage<PlayerMapProfileResponse>({
      kind: "get_player_profile",
      player_id: state.player.player_id,
      map_name: mapName,
      phases: [...SUPPORTED_PHASES],
    });
    // Stale-response guard: a second selectMap may have raced this one, the
    // slower (older) response must not overwrite the newer map's render (same
    // pattern as loadAllPlayers in ../room/room-overlay.ts).
    if (state.destroyed || state.selectedMap !== mapName) return;
    if (!res.ok) {
      // A concurrent selectMap for the same map may have created an embed
      // already. Kill its listener and timer before removing the DOM, otherwise
      // both would outlive the wipe.
      dropReplayEmbed(state);
      content.innerHTML = "";
      if (res.error === "PROFILE_NOT_FOUND") {
        // Genuine unknown route/player (the endpoint no longer 404s for a
        // missing profile, that arrives as a 200 `empty` handled below).
        renderEmptyMapState(state, content, mapName);
      } else {
        content.appendChild(makeErrorState(t("profile.err.loadFailedTitle"), humanizeError(res.error)));
        state.shell.setStatus("err", t("status.error"));
      }
      return;
    }
    state.profile = res.data;
    dropReplayEmbed(state); // same-map race: tear the embed down before wiping the DOM
    content.innerHTML = "";

    // Read-time status drives the honest empty/building states. The heatmap is
    // gated on grid data (res.data.radar, from stored replay tracks OR read-time
    // features), NOT on the textual profile: a player can have stored movement
    // yet no compatible features (e.g. after a feature_version bump). Stats render
    // only when features exist; the heatmap renders whenever grids arrived.
    const pres = readProfilePresentation(res.data);
    const hasHeatmap = !!res.data.radar;
    if (!pres.hasFeatures && !hasHeatmap) {
      // Nothing to draw at all: no feature profile and no stored-track heatmap.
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

    state.shell.setStatus("ok", "live");
    if (pres.hasFeatures) {
      content.appendChild(renderPlayerCard(res.data));
    }
    // Honest progress line for a still-building (or ready-with-pending) profile.
    const progress = profileProgressLine(pres);
    if (progress) {
      const chip = document.createElement("div");
      chip.className = "build-chip";
      chip.textContent = progress;
      content.appendChild(chip);
    }

    // Heatmap card, directly under the phase and side controls that drive it.
    if (res.data.radar) {
      const card = document.createElement("div");
      card.className = "heatmap-card";
      card.innerHTML = `
        <div class="heatmap-head">
          <h4>${state.phaseFamily} · ${escapeHtml(mapName)} · ${sideLabel(state.side)}</h4>
          <div class="right"></div>
        </div>
        <div class="heatmap-canvas-wrap"><canvas></canvas></div>
      `;
      content.appendChild(card);
      await renderHeatmapForState(state);
    }

    // ───── Tactical map: an embedded collapsible viewer showing movement and
    // grenades over the last N matches, placed below the heatmap ─────
    try {
      const backendBase = await resolveBackendUrl();
      if (!state.destroyed && state.selectedMap === mapName && state.player) {
        // Re-selecting the same map may have arrived concurrently, leaving the
        // previous embed's listener and timer alive. Tear it down first.
        dropReplayEmbed(state);
        state.replayEmbed = createReplayEmbed({
          backendBase,
          player: state.player.nickname || state.nickname,
          playerId: state.player.player_id,
          map: mapName,
        });
        content.appendChild(state.replayEmbed.el);
      }
    } catch {
      /* the embed is best-effort; never block the profile render */
    }
  } catch (e) {
    if (state.destroyed || state.selectedMap !== mapName) return; // stale failure
    dropReplayEmbed(state); // same-map race: tear the embed down before wiping the DOM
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
    head.textContent = `${state.phaseFamily} · ${state.selectedMap} · ${sideLabel(state.side)}`;
  }
  const canvas = state.shell.body.querySelector<HTMLCanvasElement>(".heatmap-card canvas");
  if (!canvas) return;

  const radar = state.profile.radar;
  const grids = state.profile.decoded_grids ?? {};
  const gridOf = (s: Side): GridPayload | null | undefined =>
    (grids as Record<string, GridPayload | null | undefined>)[`${state.phaseFamily}_grid_${s}`];

  // Rendering passes. "both" draws CT and T onto one canvas, each with its own
  // colour ramp. A single side draws itself, and when it has no data it falls
  // back to the opposite side rather than showing an empty heatmap; that
  // fallback determines both the ramp and the caption.
  let passes: Array<{ payload: GridPayload; ramp: Side }>;
  let label: string;
  if (state.side === "both") {
    passes = [];
    for (const s of ["ct", "t"] as Side[]) {
      const g = gridOf(s);
      if (g) passes.push({ payload: g, ramp: s });
    }
    if (passes.length === 0) return;
    label = passes.map((p) => p.ramp.toUpperCase()).join("+");
  } else {
    const grid = gridOf(state.side);
    const otherSide: Side = state.side === "ct" ? "t" : "ct";
    const payload = grid ?? gridOf(otherSide) ?? null;
    if (!payload) return;
    const effectiveSide: Side = grid ? state.side : otherSide;
    passes = [{ payload, ramp: effectiveSide }];
    label = `${effectiveSide.toUpperCase()}${grid ? "" : t("profile.otherSideSuffix")}`;
  }
  if (head) {
    head.textContent = `${state.phaseFamily} · ${state.selectedMap} · ${label}`;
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
        // Two layers on one canvas, drawn slightly transparent so both read.
        alpha: passes.length > 1 ? 0.5 : undefined,
      });
    }
    canvas.classList.add("painted"); // fade in on the first paint
  } catch (e) {
    // Silently skip render error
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

/**
 * An honest "no data for this map" state, plus a row of quick-pick buttons for
 * the other selectable maps. Shared by the genuine-404 path and by the case
 * where the profile is reported as empty at read time.
 */
function renderEmptyMapState(
  state: ProfileOverlayState,
  content: HTMLElement,
  mapName: string,
): void {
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

/** The "profile is still being built" placeholder: demos are still being
 *  parsed, so there is nothing to draw yet. Deliberately distinct from the
 *  empty state, which means there is genuinely no data. */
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

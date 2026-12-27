import { BETA_MAPS, faceitMapToDisplay } from "../../shared/constants";
import { escapeHtml as esc, safeAvatarUrl } from "../../shared/sanitize";
import { REPLAY_PANEL_ATTR as PANEL_ATTR } from "../shared/injected-attrs";
import {
  PREFIRE_BRAND_CSS,
  prefireBetaBadgeHtml,
  prefireMarkSvg,
  prefireWordmarkHtml,
} from "../shared/brand";
import { scrapeRoomRoster } from "./roster-scrape";
import { FACEIT_ROW_SELECTOR, roomRoot } from "./faceit-selectors";
import {
  mountHeatmapView,
  HEATMAP_VIEW_CSS,
  type HeatmapView,
  type HeatTarget,
  type TeamNames,
} from "./room-heatmap-view";
import { createReplayFrame } from "../shared/replay-embed";
import { t } from "../../shared/i18n";
import { FONT_SANS } from "../../shared/fonts";

const MAP_ICON_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"' +
  ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/>' +
  '<path d="M15 5.764v15"/><path d="M9 3.236v15"/></svg>';

export interface RosterPlayer {
  player_id: string;
  nickname: string;
  faction: "faction1" | "faction2";
  level?: number | null;
  avatar?: string | null;
}

export interface ShowPlayerOpts {
  playerId?: string | null;
}

export interface RoomReplayPanel {
  setRoster(players: RosterPlayer[]): void;
  showPlayer(nickname: string, opts?: ShowPlayerOpts): void;
  setTeamNames(names: TeamNames): void;
  setRoomMap(mapId: string | null): void;
  destroy(): void;
}

function commonAncestor(left: HTMLElement, right: HTMLElement): HTMLElement | null {
  const ancestors = new Set<HTMLElement>();
  for (let node: HTMLElement | null = left; node; node = node.parentElement) {
    ancestors.add(node);
  }
  for (let node: HTMLElement | null = right; node; node = node.parentElement) {
    if (ancestors.has(node)) return node;
  }
  return null;
}

export function findMiddleColumn(): HTMLElement | null {
  const rows = Array.from(roomRoot().querySelectorAll<HTMLElement>(FACEIT_ROW_SELECTOR));
  const visibleRows = rows
    .map((row) => {
      const rect = row.getBoundingClientRect();
      return { row, center: rect.left + rect.width / 2, width: rect.width };
    })
    .filter((row) => row.width > 0);
  if (visibleRows.length < 2) return null;

  let left = visibleRows[0];
  let right = visibleRows[0];
  for (const row of visibleRows) {
    if (row.center < left.center) left = row;
    if (row.center > right.center) right = row;
  }

  // A stacked roster has no center column. Leave the panel docked until the layout changes.
  if (right.center - left.center < 120) return null;
  const grid = commonAncestor(left.row, right.row);
  if (!grid) return null;

  const midpoint = (left.center + right.center) / 2;
  let closest: HTMLElement | null = null;
  let closestDistance = Infinity;
  for (const child of grid.children) {
    if (!(child instanceof HTMLElement) || child.querySelector(FACEIT_ROW_SELECTOR)) continue;
    const rect = child.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 60) continue;
    const distance = Math.abs(rect.left + rect.width / 2 - midpoint);
    if (distance < closestDistance) {
      closest = child;
      closestDistance = distance;
    }
  }
  return closest;
}

const MATCHMAKING_LINK = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?matchmaking(?:\/|$)/i;
const MATCHMAKING_TEXT = /подбор|matchmaking|играть снова|play again|сыграть/i;

function matchmakingColumnChild(col: HTMLElement): HTMLElement | null {
  const clickable = Array.from(col.querySelectorAll<HTMLElement>('a, button, [role="button"]'));
  const btn = clickable.find((el) => {
    const isMatchmaking = el instanceof HTMLAnchorElement && MATCHMAKING_LINK.test(el.pathname);
    const text = el.textContent?.trim() ?? "";
    if (!isMatchmaking && (text.length > 40 || !MATCHMAKING_TEXT.test(text))) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width > 40 && rect.height > 14) return true;
    const child = el.firstElementChild?.getBoundingClientRect();
    return !!child && child.width > 40 && child.height > 14;
  });
  if (!btn) return null;
  let child: HTMLElement = btn;
  while (child.parentElement && child.parentElement !== col) {
    child = child.parentElement;
  }
  return child.parentElement === col ? child : null;
}

const PANEL_CSS = `
:host { all:initial; display:block; min-width:0; }
*, *::before, *::after { box-sizing:border-box; }
.wrap {
  --accent:var(--pf-accent-text, #ff4b00); --accent-2:var(--pf-accent-hover, #ff6221);
  --bg:#121212; --surface:#1e1e1e; --hover:#292929;
  --line:rgba(241,241,241,.08); --line-2:rgba(241,241,241,.14);
  --ink:#f1f1f1; --body:#ccc; --muted:#a7a7a7;
  display:flex; flex-direction:column; width:100%; min-width:0;
  container-type:inline-size; margin:12px 0; border:1px solid var(--line); border-radius:8px;
  overflow:hidden; background:var(--bg); color:var(--ink);
  font-family:${FONT_SANS}; font-variant-numeric:tabular-nums; -webkit-font-smoothing:antialiased;
}
.wrap.dock {
  position:fixed; z-index:2147483000; right:12px; bottom:12px;
  width:min(392px, calc(100vw - 24px)); max-height:calc(100dvh - 24px); margin:0;
  overflow:auto; overscroll-behavior:contain; box-shadow:0 6px 24px rgba(0,0,0,.4);
}
.wrap.dock > * { flex-shrink:0; }
.wrap.hidden { display:none; }
.wrap button:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }

.bar { display:flex; align-items:center; gap:8px; padding:6px 6px 6px 12px;
  background:var(--surface); }
.bar .brand { display:flex; align-items:center; gap:6px; flex:none; }
.bar .brand svg { display:block; }
.bar .demo-label, .heat-view:has(.heat-empty[hidden])::after {
  flex:none; padding:3px 6px; border-radius:4px; background:#321c13;
  border:1px solid #944525; color:#ff955f; font-size:11px; font-weight:800;
  line-height:14px; letter-spacing:.06em;
}
.heat-view:has(.heat-empty[hidden])::after {
  content:"DEMO"; position:absolute; top:12px; left:12px; pointer-events:none;
}
@container (max-width:290px) { .bar .pf-beta { display:none; } }
.bar .who { font-size:12px; font-weight:700; color:var(--body);
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
.bar .who:empty { display:none; }
.bar .sp { flex:1; }
.bar button { all:unset; cursor:pointer; color:var(--muted); font-size:14px; line-height:1;
  flex:none; width:32px; height:32px; display:grid; place-items:center;
  border-radius:4px; transition:background-color .12s, color .12s; }
.bar button:hover { color:var(--ink); background:var(--hover); }

.tabs { display:flex; padding:0 6px; border-bottom:1px solid var(--line); }
.tab { all:unset; position:relative; flex:1 1 auto; min-width:0; box-sizing:border-box;
  min-height:40px; cursor:pointer; text-align:center; text-wrap:balance;
  padding:6px 8px; font-size:12px; line-height:16px; font-weight:700; text-transform:uppercase;
  color:var(--muted); transition:color .14s; }
.tab:hover { color:var(--ink); }
.tab.on { color:var(--accent); }
.tab.on::after { content:""; position:absolute; bottom:-1px; left:50%; transform:translateX(-50%);
  width:32px; height:2px; background:currentColor; border-radius:2px; }
.wrap[data-mode="heat"] .body { display:none; }

.roster { display:flex; gap:8px; padding:10px 8px; border-bottom:1px solid var(--line); }
.team { display:flex; flex-direction:column; gap:2px; flex:1; min-width:0; }
.team .lbl { font-size:10px; line-height:14px; text-transform:uppercase; color:var(--muted);
  padding:0 6px 4px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.pchip { all:unset; cursor:pointer; display:flex; align-items:center; gap:7px;
  padding:5px 6px; border-radius:4px; min-width:0; color:var(--body);
  transition:background-color .12s, color .12s; }
.pchip:hover { background:var(--hover); color:var(--ink); }
.pchip.active { background:var(--surface); color:var(--ink); box-shadow:inset 2px 0 var(--accent); }
.pchip .av { width:22px; height:22px; border-radius:50%; flex:none;
  background:var(--hover); display:grid; place-items:center;
  font-size:10px; font-weight:700; color:var(--muted); border:1px solid var(--line-2); overflow:hidden; }
.pchip .av img { width:100%; height:100%; object-fit:cover; display:block; }
.pchip .nk { font-size:12px; font-weight:700; white-space:nowrap; overflow:hidden;
  text-overflow:ellipsis; flex:1; min-width:0; }
.pchip.active .av { border-color:var(--accent); }
.pchip .lv { font-size:11px; font-weight:700; color:var(--muted); flex:none; }
@container (max-width:320px) {
  .bar, .roster { gap:4px; }
  .bar { padding-left:8px; }
  .tab { font-size:11px; padding-inline:4px; }
  .pchip { gap:4px; padding-inline:4px; }
  .pchip .av { width:18px; height:18px; }
  .pchip .nk { font-size:11px; }
  .team .lbl { padding-inline:4px; }
}

.body { position:relative; width:100%; }
.body:has(iframe) { aspect-ratio:1/1.3; }
.body iframe { position:absolute; inset:0; width:100%; height:100%; border:0; display:block; }
.state { display:flex; flex-direction:column; gap:10px; align-items:center; justify-content:center;
  padding:16px; text-align:center; text-wrap:balance; overflow-wrap:anywhere;
  color:var(--muted); font-size:12px; line-height:1.5; background:var(--bg); }
.state b { color:var(--ink); }
.state .ico { line-height:0; color:var(--accent); }
.state .ico svg { width:24px; height:24px; display:block; }
@media (prefers-reduced-motion:reduce) {
  .wrap button { transition:none; }
}
${HEATMAP_VIEW_CSS}
${PREFIRE_BRAND_CSS}
.bar .pf-word { font-size:12.5px; }
`;

type PanelMode = "map" | "heat";

export function mountRoomReplayPanel(): RoomReplayPanel {
  let destroyed = false;
  let currentNick: string | null = null;
  let currentPlayerId: string | null = null;
  let roomMapId: string | null = null;
  let roster: RosterPlayer[] = [];
  let mode: PanelMode = "map";
  let heatTarget: HeatTarget | null = null;
  let teamNames: TeamNames = { faction1: null, faction2: null };
  let rafHandle: number | null = null;
  let userClosed = false;
  const host = document.createElement("div");
  host.setAttribute(PANEL_ATTR, "1");

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = PANEL_CSS;
  shadow.appendChild(style);

  const wrap = document.createElement("div");
  wrap.className = "wrap hidden";
  wrap.dataset.mode = mode;
  wrap.innerHTML = `
    <div class="bar">
      <span class="brand">${prefireMarkSvg("room-panel", 18)}${prefireWordmarkHtml()}${prefireBetaBadgeHtml()}</span>
      <span class="demo-label">DEMO</span>
      <span class="who"></span>
      <span class="sp"></span>
      <button class="close" title="${esc(t("replay.hide"))}" aria-label="${esc(t("replay.hide"))}" type="button">✕</button>
    </div>
    <div class="tabs" role="tablist">
      <button class="tab on" type="button" data-tab="map" role="tab" id="tab-map"
        aria-selected="true" aria-controls="panel-map" tabindex="0"
        title="${esc(t("panel.tabMapTitle"))}">${esc(t("replay.tacticalMap"))}</button>
      <button class="tab" type="button" data-tab="heat" role="tab" id="tab-heat"
        aria-selected="false" aria-controls="panel-heat" tabindex="-1"
        title="${esc(t("panel.tabHeatTitle"))}">${esc(t("panel.tabHeat"))}</button>
    </div>
    <div class="roster"></div>
    <div class="body" id="panel-map" role="tabpanel" aria-labelledby="tab-map"></div>
  `;
  shadow.appendChild(wrap);

  const whoEl = wrap.querySelector<HTMLElement>(".who")!;
  const rosterEl = wrap.querySelector<HTMLElement>(".roster")!;
  const bodyEl = wrap.querySelector<HTMLElement>(".body")!;
  const tabsEl = wrap.querySelector<HTMLElement>(".tabs")!;
  showMapBody();

  const heatView: HeatmapView = mountHeatmapView({
    onTarget: (target: HeatTarget | null) => {
      heatTarget = target;
      syncActiveChip();
      updateSelectionLabel();
    },
  });
  heatView.el.id = "panel-heat";
  heatView.el.setAttribute("role", "tabpanel");
  heatView.el.setAttribute("aria-labelledby", "tab-heat");
  wrap.appendChild(heatView.el);

  const tabButtons = tabsEl.querySelectorAll<HTMLButtonElement>(".tab");
  tabButtons.forEach((tab) => {
    tab.addEventListener("click", () => setMode(tab.dataset.tab === "heat" ? "heat" : "map"));
  });
  tabsEl.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const order: PanelMode[] = ["map", "heat"];
    const at = order.indexOf(mode);
    let next: PanelMode | null = null;
    if (e.key === "ArrowRight") next = order[(at + 1) % order.length];
    else if (e.key === "ArrowLeft") next = order[(at - 1 + order.length) % order.length];
    else if (e.key === "Home") next = order[0];
    else if (e.key === "End") next = order[order.length - 1];
    if (!next) return;
    e.preventDefault();
    setMode(next);
    tabsEl.querySelector<HTMLButtonElement>(`.tab[data-tab="${next}"]`)?.focus();
  });
  wrap.querySelector<HTMLButtonElement>(".close")!.addEventListener("click", () => {
    userClosed = true;
    wrap.classList.add("hidden");
    heatView.deactivate();
  });

  function teamLabel(faction: "faction1" | "faction2"): string {
    return teamNames[faction]?.trim() || t(faction === "faction1" ? "team.team1" : "team.team2");
  }

  function updateSelectionLabel(): void {
    if (unsupportedMapDisplay()) {
      whoEl.textContent = "";
      return;
    }
    if (mode !== "heat") {
      whoEl.textContent = currentNick ?? "";
      return;
    }
    if (!heatTarget) {
      whoEl.textContent = "";
      return;
    }
    whoEl.textContent = heatTarget.kind === "team" ? teamLabel(heatTarget.faction) : heatTarget.nickname;
  }

  function chipTitle(name: string): string {
    return name + " · " + t(mode === "heat" ? "panel.tabHeat" : "replay.tacticalMap") + " · DEMO";
  }

  function refreshChipTitles(): void {
    rosterEl.querySelectorAll<HTMLElement>(".pchip").forEach((c) => {
      c.title = chipTitle(c.dataset.rawNick ?? "");
    });
  }

  function updateTabs(): void {
    wrap.dataset.mode = mode;
    tabButtons.forEach((tab) => {
      const on = tab.dataset.tab === mode;
      tab.classList.toggle("on", on);
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    });
    syncActiveChip();
    refreshChipTitles();
    updateSelectionLabel();
  }

  function setMode(next: PanelMode): void {
    if (destroyed || mode === next) return;
    mode = next;
    updateTabs();
    if (mode === "heat") {
      // A team selection belongs to the heatmap tab and survives a round trip to the replay.
      const samePlayer = heatTarget?.kind === "player" && heatTarget.playerId === currentPlayerId;
      if (heatTarget?.kind !== "team" && !samePlayer && currentPlayerId && currentNick) {
        heatView.showPlayer(currentPlayerId, currentNick);
      }
      heatView.activate();
      return;
    }
    heatView.deactivate();
    showMapBody();
  }

  function unsupportedMapDisplay(): string | null {
    if (!roomMapId) return null;
    const display = faceitMapToDisplay(roomMapId);
    return BETA_MAPS.has(display.toLowerCase()) ? null : display;
  }

  function avatarHtml(p: RosterPlayer): string {
    const url = safeAvatarUrl(p.avatar);
    if (url) return `<span class="av"><img src="${esc(url)}" alt="" loading="lazy"></span>`;
    return `<span class="av">${avatarInitial(p.nickname)}</span>`;
  }

  function avatarInitial(nickname: string): string {
    return esc((nickname.trim()[0] ?? "?").toUpperCase());
  }

  const missingAvatars = new Map<string, HTMLElement>();

  function fallbackOnAvatarError(chip: HTMLElement, nickname: string): void {
    const img = chip.querySelector<HTMLImageElement>(".av img");
    if (!img) return;
    img.addEventListener("error", () => {
      const av = chip.querySelector<HTMLElement>(".av");
      if (av) av.innerHTML = avatarInitial(nickname);
      missingAvatars.set(nickname, chip);
    });
  }

  function retryMissingAvatars(): void {
    if (missingAvatars.size === 0) return;
    const scraped = scrapeRoomRoster([...missingAvatars.keys()]);
    for (const [nickname, chip] of [...missingAvatars]) {
      const url = safeAvatarUrl(scraped.get(nickname.trim().toLowerCase())?.avatar);
      if (!url) continue;
      missingAvatars.delete(nickname);

      const av = chip.querySelector<HTMLElement>(".av");
      if (!av) continue;
      av.innerHTML = `<img src="${esc(url)}" alt="" loading="lazy">`;
      av.querySelector("img")?.addEventListener("error", () => {
        av.innerHTML = avatarInitial(nickname);
      });
    }
  }

  function renderRoster(): void {
    missingAvatars.clear();
    if (roster.length === 0) {
      rosterEl.style.display = "none";
      return;
    }
    rosterEl.style.display = "flex";

    rosterEl.innerHTML = "";
    for (const faction of ["faction1", "faction2"] as const) {
      const label = teamLabel(faction);
      const members = roster.filter((p) => p.faction === faction);
      if (members.length === 0) continue;
      const team = document.createElement("div");
      team.className = "team";
      team.innerHTML = `<div class="lbl" title="${esc(label)}">${esc(label)}</div>`;
      for (const p of members) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "pchip";
        chip.dataset.nick = p.nickname.toLowerCase();
        chip.dataset.rawNick = p.nickname;
        chip.title = chipTitle(p.nickname);
        chip.innerHTML = `${avatarHtml(p)}<span class="nk">${esc(p.nickname)}</span>${p.level != null ? `<span class="lv">${esc(String(p.level))}</span>` : ""}`;
        fallbackOnAvatarError(chip, p.nickname);
        chip.addEventListener("click", () => selectPlayer(p.nickname, p.player_id));
        team.appendChild(chip);
      }
      rosterEl.appendChild(team);
    }
    syncActiveChip();
  }

  function syncActiveChip(): void {
    const shown =
      mode === "heat" ? (heatTarget?.kind === "player" ? heatTarget.nickname : null) : currentNick;
    const want = shown?.toLowerCase() ?? "";
    rosterEl.querySelectorAll<HTMLElement>(".pchip").forEach((c) => {
      const active = want !== "" && c.dataset.nick === want;
      c.classList.toggle("active", active);
      c.setAttribute("aria-pressed", String(active));
    });
  }

  function showMapBody(): void {
    const unsupported = unsupportedMapDisplay();
    if (unsupported) {
      bodyEl.innerHTML =
        '<div class="state"><div class="ico">' +
        MAP_ICON_SVG +
        "</div><div>" +
        t("panel.unsupportedNotice", { map: esc(unsupported) }) +
        "</div></div>";
    } else if (currentNick) {
      if (!bodyEl.querySelector("iframe")) bodyEl.replaceChildren(createReplayFrame());
    } else {
      bodyEl.innerHTML = '<div class="state"><div>' + t("panel.pickPlayerPrompt") + "</div></div>";
    }
  }

  function selectPlayer(nickname: string, playerId: string | null): void {
    if (destroyed) return;
    currentNick = nickname;
    currentPlayerId = playerId?.trim() || null;
    userClosed = false;
    wrap.classList.remove("hidden");
    syncActiveChip();
    updateSelectionLabel();
    ensureMounted();
    if (mode === "heat") {
      if (currentPlayerId) heatView.showPlayer(currentPlayerId, nickname);
      heatView.activate();
    } else {
      if (currentPlayerId) heatView.noteSelection(currentPlayerId, nickname);
      showMapBody();
    }
    host.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }

  function showPlayer(nickname: string, opts?: ShowPlayerOpts): void {
    if (destroyed) return;
    mode = "map";
    updateTabs();
    heatView.deactivate();
    selectPlayer(nickname, opts?.playerId ?? null);
  }

  function looksFaceitNative(el: Element): boolean {
    const cls = typeof el.className === "string" ? el.className : "";
    return /\bsc-[a-z0-9]/i.test(cls) || /[A-Za-z]{2,}__[A-Za-z]/.test(cls);
  }

  function isForeignInjected(el: Element): boolean {
    if (el === host) return false;
    if (el instanceof HTMLElement && el.hasAttribute(PANEL_ATTR)) return false;
    return !looksFaceitNative(el);
  }

  function desiredRef(col: HTMLElement): Node | null {
    const anchor = matchmakingColumnChild(col);
    if (anchor && anchor.parentElement === col) return anchor.nextSibling;
    for (const ch of Array.from(col.children)) {
      if (isForeignInjected(ch)) return ch;
    }
    return null;
  }

  function positionInColumn(col: HTMLElement): void {
    wrap.classList.remove("dock");

    const ref = desiredRef(col);
    if (ref === host) return;
    if (host.parentElement === col && host.nextSibling === ref) return;
    col.insertBefore(host, ref);
  }

  function ensureMounted(): void {
    if (destroyed) return;
    // Reparenting an attached iframe would reset the replay timeline.
    if (host.isConnected && !wrap.classList.contains("dock")) return;
    const col = findMiddleColumn();
    if (col) {
      positionInColumn(col);
    } else if (!host.isConnected) {
      wrap.classList.add("dock");
      document.body.appendChild(host);
    }
  }

  const schedule = (): void => {
    if (destroyed || rafHandle !== null) return;
    rafHandle = window.requestAnimationFrame(() => {
      rafHandle = null;
      ensureMounted();
      retryMissingAvatars();
    });
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true });
  ensureMounted();
  return {
    setTeamNames(names): void {
      if (destroyed) return;
      teamNames = { faction1: names.faction1 ?? null, faction2: names.faction2 ?? null };
      heatView.setTeamNames(teamNames);
      renderRoster();
      updateSelectionLabel();
    },
    setRoomMap(mapId): void {
      if (destroyed) return;
      roomMapId = mapId;
      heatView.setRoomMap(mapId);
      showMapBody();
      updateSelectionLabel();
    },
    setRoster(players): void {
      if (destroyed) return;
      roster = players.slice();
      heatView.setRoster(
        players.map((p) => ({
          player_id: p.player_id,
          nickname: p.nickname,
          faction: p.faction,
        })),
      );
      renderRoster();
      if (players.length > 0 && !userClosed) wrap.classList.remove("hidden");
      ensureMounted();
    },
    showPlayer,
    destroy(): void {
      destroyed = true;
      if (rafHandle !== null) window.cancelAnimationFrame(rafHandle);
      heatView.destroy();
      observer.disconnect();
      host.remove();
    },
  };
}

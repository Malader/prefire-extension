import { escapeHtml } from "../../shared/sanitize";
import { prefireMarkSvg } from "../shared/brand";
import { HWM_ATTR, HWM_POPOVER_ID, STREAK_ATTR } from "../shared/injected-attrs";
import { ARROW_PATHS, HANDSHAKE_PATHS, SWORDS_PATHS, svgIcon } from "../shared/lucide";
import { relTime } from "../../shared/rel-time";
import { FONT_MONO, FONT_SANS } from "../../shared/fonts";

export type HwmRelation = "with" | "against";

export type HwmResult = "win" | "loss" | undefined;

export interface HwmMatchRef {
  matchId: string;
  map: string;
  endTime: string;
  relation: HwmRelation;
  result: HwmResult;
}

export interface HwmSummary {
  total: number;
  withCount: number;
  againstCount: number;
  withRecord: {
    wins: number;
    losses: number;
  };
  againstRecord: {
    wins: number;
    losses: number;
  };
  matches: HwmMatchRef[];
}

export interface HwmStrings {
  ariaFor: string;
  withLabel: string;
  againstLabel: string;
  totalLabel: string;
  winRate: string;
  now: string;
  agoMin: string;
  agoHour: string;
  agoDay: string;
  agoWeek: string;
  agoMonth: string;
}
export { HWM_ATTR, HWM_POPOVER_ID };
const BADGE_CSS = `
:host { all:initial; }
:host([data-inline]) {
  container-type:inline-size; flex:0 1 auto;
  width:calc(32px + var(--digits)); min-width:max(24px, 8px + var(--digits));
}
:host([data-inline][data-large]) { width:calc(22px + var(--digits)); }
.hwm-btn {
  display:inline-flex; align-items:center; gap:4px;
  justify-content:center; box-sizing:border-box; width:100%; min-height:21px; white-space:nowrap;
  background:#262626;
  border:1px solid rgba(241,241,241,.12); border-radius:4px; padding:3px 6px;
  color:#fff; cursor:pointer;
  font-family:${FONT_SANS}; font-size:11px; font-weight:700;
  line-height:1;
  font-variant-numeric:tabular-nums;
  -webkit-font-smoothing:antialiased;
  transition-property:background-color, transform;
  transition-duration:.12s; transition-timing-function:ease;
}
.hwm-btn:hover { background:#383838; }
.hwm-btn:active { transform:scale(0.96); }
.hwm-btn:focus-visible { outline:2px solid #ffa161; outline-offset:2px; }
.hwm-btn--overlay { position:absolute; top:2px; left:96px; width:auto; z-index:6; }
.hwm-btn svg { display:block; min-width:0; }
.hwm-n { flex:none; }
:host([data-large]) .hwm-btn { gap:2px; padding-inline:3px; font-size:10px; }

@container (max-width:49px) {
  .hwm-btn { gap:2px; padding-inline:3px; }
}
@container (max-width:42px) {
  :host([data-large]) .hwm-btn svg { display:none; }
}
@container (max-width:34px) {
  .hwm-btn svg { display:none; }
}
@media (prefers-reduced-motion: reduce){ .hwm-btn { transition:none; } }
`;

const ROW_HEIGHT = 33;
const WINDOW_ROWS = 24;
const POP_CSS = `
:host { all: initial; }
.hwm-pop {
  position:fixed; width:268px; max-width:calc(100vw - 16px); max-height:calc(100dvh - 16px); box-sizing:border-box;
  background:#121212; border:1px solid rgba(255,255,255,.12); border-radius:8px;

  box-shadow:
    0 1px 2px rgba(0,0,0,.3),
    0 8px 24px rgba(0,0,0,.4),
    0 24px 60px rgba(0,0,0,.55);
  z-index:2147483647;
  font-family:${FONT_SANS};
  color:#fff; overflow:hidden; display:flex; flex-direction:column;
  -webkit-font-smoothing:antialiased;
}
.hwm-pop svg { display:block; flex:none; }

.hwm-total, .hwm-num, .hwm-rec, .hwm-wl, .hwm-ago {
  font-family:${FONT_MONO};
  font-variant-numeric:tabular-nums; letter-spacing:-.02em;
}
.hwm-head {
  padding:10px 12px; display:flex; gap:8px; align-items:center;
  background:#1e1e1e; border-bottom:1px solid rgba(255,255,255,.06);
}
.hwm-name {
  font-size:13px; font-weight:650; letter-spacing:-.01em; min-width:0;
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
}
.hwm-tot { margin-left:auto; display:flex; align-items:baseline; gap:5px; flex:none; }
.hwm-total { font-size:13px; font-weight:600; }
.hwm-total-label {
  font-style:normal; font-size:9px; font-weight:700; text-transform:uppercase;
  letter-spacing:.11em; color:#a7a7a7;
}

.hwm-stats {
  display:grid; grid-template-columns:1fr 1fr; margin:12px 12px 11px;
  background:#1e1e1e; border:1px solid rgba(255,255,255,.06); border-radius:6px;
  overflow:hidden;
}
.hwm-stat {
  padding:9px 11px 10px; border-right:1px solid rgba(255,255,255,.06);
  display:flex; flex-direction:column; gap:3px;
}
.hwm-stat:last-child { border-right:none; }
.hwm-num { font-size:17px; font-weight:600; line-height:1.05; }

.hwm-num--with { color:#4aa3ff; }
.hwm-num--against { color:#ff6221; }
.hwm-label {
  display:flex; align-items:center; gap:5px;
  font-size:9.5px; font-weight:600; text-transform:uppercase; letter-spacing:.1em;
  color:#a7a7a7;
}
.hwm-label svg { opacity:.75; }
.hwm-rec { font-size:10.5px; font-weight:600; color:#a7a7a7; margin-top:1px; }
.hwm-rec .w { color:#00d563; }
.hwm-rec .l { color:#e63946; }

.hwm-bar {
  display:flex; height:3px; background:#2f2f2f; border-radius:999px;
  overflow:hidden; margin-top:4px;
}
.hwm-bar--na { background:#252525; }
.hwm-bar-win { height:100%; background:#00d563; }
.hwm-bar-loss { height:100%; background:#e63946; }
.hwm-list { max-height:196px; overflow-y:auto; overflow-anchor:none; overscroll-behavior:contain; }
.hwm-list::-webkit-scrollbar { width:4px; }
.hwm-list::-webkit-scrollbar-thumb { background:rgba(255,255,255,.12); border-radius:999px; }
.hwm-row {
  display:grid; grid-template-columns:auto auto 1fr auto auto; gap:8px;
  box-sizing:border-box; height:${ROW_HEIGHT}px;
  align-items:center; padding:7px 12px; position:relative;
  border-top:1px solid rgba(255,255,255,.06);
  text-decoration:none; color:inherit;
  transition:background-color .12s linear;
}

.hwm-row::before {
  content:""; position:absolute; left:0; top:0; bottom:0; width:2px;
  background:#ff4b00; opacity:0; transition:opacity .12s linear;
}
.hwm-row:hover { background:rgba(255,255,255,.04); }
.hwm-row:hover::before, .hwm-row:focus-visible::before { opacity:1; }
.hwm-row:hover .hwm-arr, .hwm-row:focus-visible .hwm-arr { opacity:.9; }
.hwm-row:focus-visible { outline:2px solid #ffa161; outline-offset:-2px; }
.hwm-wl {
  width:19px; height:18px; border-radius:4px; font-size:10px; font-weight:700;
  display:inline-flex; align-items:center; justify-content:center;
}
.hwm-wl--win { background:rgba(0,213,99,.14); color:#00d563; }
.hwm-wl--loss { background:rgba(230,57,70,.14); color:#e63946; }
.hwm-wl--na { background:#252525; color:#a7a7a7; }
.hwm-rel { display:inline-flex; }
.hwm-rel--with { color:#4aa3ff; }
.hwm-rel--against { color:#ff6221; }
.hwm-map {
  font-size:12.5px; color:#ebebeb; min-width:0;
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
}
.hwm-ago { font-size:10px; font-weight:500; color:#a7a7a7; }

.hwm-arr { color:#a7a7a7; opacity:.45; transition:opacity .12s linear; }
@media (prefers-reduced-motion: reduce){
  .hwm-row, .hwm-row::before, .hwm-arr { transition:none; }
}
`;

function statTileHtml(
  kind: HwmRelation,
  count: number,
  label: string,
  rec: {
    wins: number;
    losses: number;
  },
  winRateTpl: string,
): string {
  const played = rec.wins + rec.losses;
  const recHtml =
    `<div class="hwm-rec"><span class="w">${rec.wins}W</span> ` +
    `<span class="l">${rec.losses}L</span></div>`;

  const winPct = played > 0 ? Math.round((rec.wins / played) * 100) : 0;
  const barHtml =
    played > 0
      ? `<div class="hwm-bar" aria-label="${escapeHtml(winRateTpl.replace("{pct}", String(winPct)))}"><div class="hwm-bar-win" style="width:${winPct}%"></div>` +
        `<div class="hwm-bar-loss" style="width:${100 - winPct}%"></div></div>`
      : '<div class="hwm-bar hwm-bar--na"></div>';

  const icon = svgIcon(kind === "with" ? HANDSHAKE_PATHS : SWORDS_PATHS, 11);
  return (
    `<div class="hwm-stat"><div class="hwm-num hwm-num--${kind}">${count}</div>` +
    `<div class="hwm-label">${icon}${escapeHtml(label)}</div>${recHtml}${barHtml}</div>`
  );
}

function rowHtml(m: HwmMatchRef, strings: HwmStrings): string {
  const wl =
    m.result === "win"
      ? { text: "W", cls: "hwm-wl--win" }
      : m.result === "loss"
        ? { text: "L", cls: "hwm-wl--loss" }
        : { text: "–", cls: "hwm-wl--na" };

  const relTitle = m.relation === "with" ? strings.withLabel : strings.againstLabel;
  const relIcon = svgIcon(m.relation === "with" ? HANDSHAKE_PATHS : SWORDS_PATHS, 14);
  return (
    `<a class="hwm-row" target="_blank" rel="noopener"` +
    ` href="https://www.faceit.com/ru/cs2/room/${encodeURIComponent(m.matchId)}">` +
    `<span class="hwm-wl ${wl.cls}">${wl.text}</span>` +
    `<span class="hwm-rel hwm-rel--${m.relation}" title="${escapeHtml(relTitle)}">${relIcon}</span>` +
    `<span class="hwm-map">${escapeHtml(m.map || "—")}</span>` +
    `<span class="hwm-ago">${escapeHtml(relTime(m.endTime, strings))}</span>` +
    svgIcon(ARROW_PATHS, 12, "hwm-arr") +
    "</a>"
  );
}

function mountHistory(list: HTMLElement, matches: HwmMatchRef[], strings: HwmStrings): void {
  const html = (from: number, to: number) =>
    matches
      .slice(from, to)
      .map((m) => rowHtml(m, strings))
      .join("");
  if (matches.length <= WINDOW_ROWS) {
    list.innerHTML = html(0, matches.length);
    return;
  }
  const rows = document.createElement("div");
  list.appendChild(rows);

  let start = -WINDOW_ROWS;
  const render = (): void => {
    const first = Math.floor(list.scrollTop / ROW_HEIGHT);
    const next = Math.max(0, Math.min(first - 8, matches.length - WINDOW_ROWS));
    if (next === start) return;
    const end = next + WINDOW_ROWS;
    if (Math.abs(next - start) >= WINDOW_ROWS) {
      rows.innerHTML = html(next, end);
    } else if (next > start) {
      for (let i = start; i < next; i++) rows.firstElementChild!.remove();
      rows.insertAdjacentHTML("beforeend", html(start + WINDOW_ROWS, end));
    } else {
      for (let i = next; i < start; i++) rows.lastElementChild!.remove();
      rows.insertAdjacentHTML("afterbegin", html(next, start));
    }
    rows.style.paddingBlock = `${next * ROW_HEIGHT}px ${(matches.length - end) * ROW_HEIGHT}px`;
    start = next;
  };
  render();
  list.addEventListener("scroll", render, { passive: true });
}

let openPop: {
  host: HTMLElement;
  btn: HTMLElement;
  list: HTMLElement;
  dispose: () => void;
} | null = null;

export function closeHwmPopover(): void {
  if (!openPop) return;
  openPop.dispose();
  openPop.host.remove();
  openPop = null;
}

function placePopover(pop: HTMLElement, btn: HTMLElement): void {
  const r = btn.getBoundingClientRect();
  const w = pop.offsetWidth || 264;
  const h = pop.offsetHeight;
  const left = Math.min(Math.max(r.left, 8), Math.max(8, window.innerWidth - 8 - w));
  let top = r.bottom + 6;
  if (top + h > window.innerHeight - 8) {
    top = Math.max(8, r.top - 6 - h);
  }
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function openHwmPopover(badge: Badge, scrollTop = 0): void {
  const { btn, nickname, summary, strings, loadMap } = badge;
  closeHwmPopover();

  const host = document.createElement("div");
  host.id = HWM_POPOVER_ID;
  host.setAttribute(HWM_ATTR, "");

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = POP_CSS;

  const pop = document.createElement("div");
  pop.className = "hwm-pop";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", strings.ariaFor.replace("{name}", nickname));
  pop.innerHTML =
    `<div class="hwm-head">${prefireMarkSvg("hwm", 15)}` +
    `<span class="hwm-name">${escapeHtml(nickname)}</span>` +
    `<span class="hwm-tot"><b class="hwm-total">${summary.total}</b>` +
    `<i class="hwm-total-label">${escapeHtml(strings.totalLabel)}</i></span></div>` +
    `<div class="hwm-stats">` +
    statTileHtml("with", summary.withCount, strings.withLabel, summary.withRecord, strings.winRate) +
    statTileHtml(
      "against",
      summary.againstCount,
      strings.againstLabel,
      summary.againstRecord,
      strings.winRate,
    ) +
    "</div>" +
    '<div class="hwm-list" tabindex="0"></div>';

  const list = pop.querySelector<HTMLElement>(".hwm-list")!;
  mountHistory(list, summary.matches, strings);
  shadow.append(style, pop);
  document.body.appendChild(host);
  if (scrollTop) list.scrollTop = scrollTop;
  if (loadMap) fillVisibleMaps(list, summary.matches, loadMap);
  const reposition = (): void => {
    const r = btn.getBoundingClientRect();
    if (!btn.isConnected || r.bottom < 0 || r.top > window.innerHeight) {
      closeHwmPopover();
      return;
    }
    placePopover(pop, btn);
  };

  const onKeydown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") closeHwmPopover();
  };

  const onDocClick = (e: MouseEvent): void => {
    const path: EventTarget[] = typeof e.composedPath === "function" ? e.composedPath() : [];
    for (const n of path) {
      if (n instanceof Element && n.hasAttribute(HWM_ATTR)) return;
    }
    const t = e.target;
    if (t instanceof Element && t.closest(`[${HWM_ATTR}]`)) return;
    closeHwmPopover();
  };
  document.addEventListener("keydown", onKeydown);
  document.addEventListener("click", onDocClick);
  document.addEventListener("scroll", reposition, { capture: true, passive: true });
  window.addEventListener("resize", reposition, { passive: true });
  openPop = {
    host,
    btn,
    list,
    dispose: () => {
      document.removeEventListener("keydown", onKeydown);
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("scroll", reposition, { capture: true });
      window.removeEventListener("resize", reposition);
    },
  };
  reposition();
}

export function nickLeaf(card: HTMLElement, nickname: string): HTMLElement | null {
  const target = nickname.trim().toLowerCase();
  if (!target) return null;
  for (const el of Array.from(card.querySelectorAll<HTMLElement>("span,div,h5,h6,p,a,strong"))) {
    if (el.childElementCount !== 0) continue;
    if ((el.textContent ?? "").trim().toLowerCase() === target) return el;
  }
  return null;
}

type MapLoader = (matchId: string) => Promise<string>;

function fillVisibleMaps(list: HTMLElement, matches: HwmMatchRef[], load: MapLoader): void {
  const tried = new Set<string>();
  let busy = false;
  const fill = async (): Promise<void> => {
    if (busy || !list.isConnected) return;
    const first = Math.floor(list.scrollTop / ROW_HEIGHT);
    const end = Math.ceil((list.scrollTop + list.clientHeight) / ROW_HEIGHT);
    const match = matches.slice(first, end).find((m) => !m.map && !tried.has(m.matchId));
    if (!match) return;
    tried.add(match.matchId);
    busy = true;

    const name = await load(match.matchId).catch(() => "");
    busy = false;
    if (!list.isConnected) return;
    if (name) {
      match.map = name;
      for (const link of list.querySelectorAll<HTMLAnchorElement>(".hwm-row")) {
        if (link.pathname.endsWith("/" + encodeURIComponent(match.matchId))) {
          link.querySelector(".hwm-map")!.textContent = name;
        }
      }
    }
    void fill();
  };
  list.addEventListener("scroll", fill, { passive: true });
  void fill();
}

interface Badge {
  loadMap?: MapLoader;
  host: HTMLElement;
  btn: HTMLButtonElement;
  nickname: string;
  summary: HwmSummary;
  strings: HwmStrings;
}
const badges = new WeakMap<HTMLElement, Badge>();

function createBadge(nickname: string, summary: HwmSummary, strings: HwmStrings): Badge {
  const host = document.createElement("span");
  host.setAttribute(HWM_ATTR, "");

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = BADGE_CSS;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "hwm-btn";
  btn.setAttribute("aria-haspopup", "dialog");
  btn.innerHTML = `${svgIcon(HANDSHAKE_PATHS, 13)}<span class="hwm-n"></span>`;

  const badge = { host, btn, nickname, summary, strings };
  badges.set(host, badge);
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (openPop && openPop.btn === btn) {
      closeHwmPopover();
    } else {
      openHwmPopover(badge);
    }
  });
  shadow.append(style, btn);
  return badge;
}

export function clearHwmBadge(card: HTMLElement): void {
  const host = card.querySelector<HTMLElement>(`[${HWM_ATTR}]`);
  if (openPop && (!openPop.btn.isConnected || (host && badges.get(host)?.btn === openPop.btn))) {
    closeHwmPopover();
  }
  host?.remove();
}

export function mountHwmBadge(
  card: HTMLElement,
  nickname: string,
  summary: HwmSummary,
  strings: HwmStrings,
  loadMap?: MapLoader,
): void {
  if (summary.total <= 0) {
    clearHwmBadge(card);
    return;
  }
  if (openPop && !openPop.btn.isConnected) closeHwmPopover();
  const existing = card.querySelector<HTMLElement>(`[${HWM_ATTR}]`);
  const current = existing && badges.get(existing);
  if (!current) existing?.remove();
  const badge = current ?? createBadge(nickname, summary, strings);
  const { host, btn } = badge;
  badge.loadMap = loadMap;
  if (
    !current ||
    badge.summary !== summary ||
    badge.nickname !== nickname ||
    badge.strings.ariaFor !== strings.ariaFor
  ) {
    const sameName = badge.nickname === nickname;
    badge.nickname = nickname;
    badge.summary = summary;
    badge.strings = strings;

    const label = strings.ariaFor.replace("{name}", nickname);
    btn.setAttribute("aria-label", label);
    btn.title = `${label} · ${summary.total} ${strings.totalLabel}`;

    const count = String(summary.total);
    btn.querySelector(".hwm-n")!.textContent = count;
    host.style.setProperty("--digits", `${count.length * 7}px`);
    host.toggleAttribute("data-large", count.length > 3);
    if (openPop?.btn === btn) {
      if (sameName) openHwmPopover(badge, openPop.list.scrollTop);
      else closeHwmPopover();
    }
  }
  placeBadge(card, nickname, host, btn);
}

function placeBadge(card: HTMLElement, nickname: string, host: HTMLElement, btn: HTMLElement): void {
  let anchor = nickLeaf(card, nickname);
  if (anchor?.nextElementSibling?.hasAttribute(STREAK_ATTR)) {
    anchor = anchor.nextElementSibling as HTMLElement;
  }
  if (anchor?.parentElement) {
    if (
      host.parentElement === anchor.parentElement &&
      host.hasAttribute("data-inline") &&
      anchor.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_FOLLOWING
    )
      return;
    btn.classList.remove("hwm-btn--overlay");
    host.setAttribute("data-inline", "");
    host.style.display = "inline-flex";
    host.style.verticalAlign = "middle";
    host.style.marginLeft = "6px";
    anchor.insertAdjacentElement("afterend", host);
    return;
  }
  if (host.parentElement === card && btn.classList.contains("hwm-btn--overlay")) return;
  host.removeAttribute("data-inline");
  host.style.display = "";
  host.style.marginLeft = "";
  host.style.verticalAlign = "";

  const pos = getComputedStyle(card).position;
  if (pos === "static" || pos === "") {
    card.style.position = "relative";
  }
  btn.classList.add("hwm-btn--overlay");
  card.appendChild(host);
}

export function clearHwmUi(): void {
  closeHwmPopover();
  document.querySelectorAll(`[${HWM_ATTR}]`).forEach((e) => e.remove());
}

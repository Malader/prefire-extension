import { escapeHtml } from "../../shared/sanitize";
import { FONT_MONO, FONT_SANS } from "../../shared/fonts";
import { PREFIRE_BRAND_CSS, prefireMarkSvg, prefireWordmarkHtml } from "../shared/brand";
import { NOTIF_ATTR, NOTIF_POPOVER_ID } from "../shared/injected-attrs";
import { ARROW_PATHS, HANDSHAKE_PATHS, SWORDS_PATHS, svgIcon } from "../shared/lucide";
import { relTime } from "../../shared/rel-time";
import { notifRowAnchorSlot } from "./notification-selectors";
import type { NotifMatchRef } from "./notification-attribution";
import type { NotifKind } from "./notification-classify";

export type { NotifMatchRef } from "./notification-attribution";
export type { NotifKind } from "./notification-classify";

export type NotifCardState = "ready" | "loading" | "not-found";

export interface NotifCardData {
  kind: NotifKind;
  playerName: string;
  reason: string;
  matches: NotifMatchRef[];
  exact: boolean;
  state: NotifCardState;
  locale: string;
}

export interface NotifStrings {
  btn: string;
  ariaFor: string;
  ariaNoName: string;
  titleBan: string;
  titleElo: string;
  reasonLabel: string;
  matchHeading: string;
  matchesHeading: string;
  withLabel: string;
  againstLabel: string;
  win: string;
  loss: string;
  exact: string;
  uncertain: string;
  notFound: string;
  loading: string;
  now: string;
  agoMin: string;
  agoHour: string;
  agoDay: string;
  agoWeek: string;
  agoMonth: string;
}
const BAN_PATHS = '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>';
const ROTATE_PATHS = '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>';
const CROSSHAIR_PATHS =
  '<circle cx="12" cy="12" r="10"/>' +
  '<line x1="22" x2="18" y1="12" y2="12"/><line x1="6" x2="2" y1="12" y2="12"/>' +
  '<line x1="12" x2="12" y1="6" y2="2"/><line x1="12" x2="12" y1="22" y2="18"/>';

const BTN_CSS = `
:host { all: initial; }
.nf-btn {
  display:inline-flex; align-items:center; gap:4px;
  background:rgba(255,75,0,.1); border:1px solid rgba(255,75,0,.36);
  border-radius:4px; padding:2px 6px; color:#ff8857; cursor:pointer; text-transform:uppercase;
  font-family:${FONT_SANS}; font-size:11px; font-weight:700; line-height:14px;
  -webkit-font-smoothing:antialiased; white-space:nowrap;
  transition-property:background-color, border-color, color, transform;
  transition-duration:.12s; transition-timing-function:ease;
}
.nf-btn:hover { background:rgba(255,90,31,.18); border-color:rgba(255,90,31,.62); color:#ffb98a; }
.nf-btn:active { transform:scale(0.96); }
.nf-btn:focus-visible { outline:2px solid #ffa161; outline-offset:2px; }
.nf-btn[data-state="loading"] { opacity:.72; }
.nf-btn svg { display:block; flex:none; }
@media (prefers-reduced-motion: reduce){ .nf-btn { transition:none; } }
`;

const POP_CSS = `
:host { all: initial; }
.nf-pop {
  position:fixed; width:296px; max-width:calc(100vw - 16px); max-height:calc(100dvh - 16px); box-sizing:border-box;
  background:#121212; border:1px solid rgba(255,255,255,.12); border-radius:8px;
  box-shadow:
    0 1px 2px rgba(0,0,0,.3),
    0 8px 24px rgba(0,0,0,.4),
    0 24px 60px rgba(0,0,0,.55);
  z-index:2147483647;
  font-family:${FONT_SANS}; color:#fff; overflow:hidden;
  display:flex; flex-direction:column;
  -webkit-font-smoothing:antialiased;
}
.nf-pop svg { display:block; flex:none; }
.nf-wl, .nf-ago { font-family:${FONT_MONO}; font-variant-numeric:tabular-nums; letter-spacing:-.02em; }
.nf-head {
  padding:10px 12px; display:flex; gap:8px; align-items:flex-start;
  background:#1e1e1e; border-bottom:1px solid rgba(255,255,255,.06);
}

.nf-brand { display:inline-flex; align-items:center; gap:5px; flex:none;
  margin-top:1px; opacity:.85; }
.nf-brand svg { display:block; flex:none; }

.nf-brand .pf-word { font-size:10px; }

.nf-titles { display:flex; flex-direction:column; gap:2px; min-width:0; flex:1; }
.nf-kind {
  display:flex; align-items:center; gap:5px;
  font-style:normal; font-size:9px; font-weight:700; text-transform:uppercase;
  letter-spacing:.11em; color:#a7a7a7;
}
.nf-kind svg { opacity:.75; }

.nf-kind--solo { font-size:12px; letter-spacing:.02em; text-transform:none; color:#fff; font-weight:650; }
.nf-name {
  font-size:13px; font-weight:650; letter-spacing:-.01em;
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
}
.nf-reason {
  margin:11px 12px 0; padding:9px 11px;
  background:#1e1e1e; border:1px solid rgba(255,255,255,.06); border-radius:6px;
  display:flex; flex-direction:column; gap:3px;
}
.nf-reason-label {
  font-style:normal; font-size:9px; font-weight:700; text-transform:uppercase;
  letter-spacing:.11em; color:#a7a7a7;
}
.nf-reason-val { font-size:13px; font-weight:600; color:#ff6221; }
.nf-note {
  margin:10px 12px 11px; font-size:11.5px; line-height:1.4; color:#a7a7a7;
}

.nf-note--exact { color:#ebebeb; }
.nf-sub {
  padding:0 12px 6px; font-size:9px; font-weight:700; text-transform:uppercase;
  letter-spacing:.11em; color:#a7a7a7;
}
.nf-list { max-height:196px; overflow-y:auto; }
.nf-list::-webkit-scrollbar { width:4px; }
.nf-list::-webkit-scrollbar-thumb { background:rgba(255,255,255,.12); border-radius:999px; }
.nf-row {
  display:grid; grid-template-columns:auto auto 1fr auto auto; gap:8px;
  align-items:center; padding:7px 12px; position:relative;
  border-top:1px solid rgba(255,255,255,.06);
  text-decoration:none; color:inherit;
  transition:background-color .12s linear;
}
.nf-row::before {
  content:""; position:absolute; left:0; top:0; bottom:0; width:2px;
  background:#ff4b00; opacity:0; transition:opacity .12s linear;
}
.nf-row:hover { background:rgba(255,255,255,.04); }
.nf-row:hover::before, .nf-row:focus-visible::before { opacity:1; }
.nf-row:hover .nf-arr, .nf-row:focus-visible .nf-arr { opacity:.9; }
.nf-row:focus-visible { outline:2px solid #ffa161; outline-offset:-2px; }
.nf-wl {
  width:19px; height:18px; border-radius:4px; font-size:10px; font-weight:700;
  display:inline-flex; align-items:center; justify-content:center;
}
.nf-wl--win { background:rgba(0,213,99,.14); color:#00d563; }
.nf-wl--loss { background:rgba(230,57,70,.14); color:#e63946; }
.nf-wl--na { background:#252525; color:#a7a7a7; }
.nf-rel { display:inline-flex; }
.nf-rel--with { color:#4aa3ff; }
.nf-rel--against { color:#ff6221; }
.nf-map {
  font-size:12.5px; color:#ebebeb; min-width:0;
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
}
.nf-ago { font-size:10px; font-weight:500; color:#a7a7a7; }

.nf-arr { color:#a7a7a7; opacity:.45; transition:opacity .12s linear; }

.nf-skel { padding:12px 12px 2px; display:flex; flex-direction:column; gap:8px; }
.nf-skel-line, .nf-skel-row {
  display:block; border-radius:6px;
  background:linear-gradient(90deg,#1c1c1c 25%,#262626 37%,#1c1c1c 63%);
  background-size:400% 100%;
  animation:nf-shimmer 1.4s ease infinite;
}
.nf-skel-line { height:10px; }
.nf-skel-line--short { width:58%; }
.nf-skel-row { height:26px; }
@keyframes nf-shimmer { 0% { background-position:100% 50%; } 100% { background-position:0 50%; } }
@media (prefers-reduced-motion: reduce){
  .nf-row, .nf-row::before, .nf-arr { transition:none; }
  .nf-skel-line, .nf-skel-row { animation:none; }
}
`;

function roomUrl(matchId: string, locale: string): string {
  const loc = (locale || "").trim() || "en";
  return (
    `https://www.faceit.com/${encodeURIComponent(loc)}` + `/cs2/room/${encodeURIComponent(matchId)}`
  );
}

function ariaLabel(data: NotifCardData, strings: NotifStrings): string {
  const name = data.playerName.trim();
  return name ? strings.ariaFor.replace("{name}", name) : strings.ariaNoName;
}

function matchRowHtml(m: NotifMatchRef, locale: string, strings: NotifStrings): string {
  const wl =
    m.result === "win"
      ? { text: strings.win, cls: "nf-wl--win" }
      : m.result === "loss"
        ? { text: strings.loss, cls: "nf-wl--loss" }
        : { text: "–", cls: "nf-wl--na" };

  const relTitle = m.relation === "with" ? strings.withLabel : strings.againstLabel;
  const relIcon = svgIcon(m.relation === "with" ? HANDSHAKE_PATHS : SWORDS_PATHS, 14);
  return (
    `<a class="nf-row" target="_blank" rel="noopener"` +
    ` href="${escapeHtml(roomUrl(m.matchId, locale))}">` +
    `<span class="nf-wl ${wl.cls}">${escapeHtml(wl.text)}</span>` +
    `<span class="nf-rel nf-rel--${m.relation}" title="${escapeHtml(relTitle)}">${relIcon}</span>` +
    `<span class="nf-map">${escapeHtml(m.map || "—")}</span>` +
    `<span class="nf-ago">${escapeHtml(relTime(m.endTime, strings))}</span>` +
    svgIcon(ARROW_PATHS, 12, "nf-arr") +
    "</a>"
  );
}

function headHtml(data: NotifCardData, strings: NotifStrings): string {
  const title = data.kind === "ban-report" ? strings.titleBan : strings.titleElo;
  const icon = svgIcon(data.kind === "ban-report" ? BAN_PATHS : ROTATE_PATHS, 11);
  const name = data.playerName.trim();
  const titles = name
    ? `<div class="nf-titles"><i class="nf-kind">${icon}${escapeHtml(title)}</i>` +
      `<span class="nf-name">${escapeHtml(name)}</span></div>`
    : `<div class="nf-titles"><span class="nf-kind nf-kind--solo">${icon}` +
      `${escapeHtml(title)}</span></div>`;

  const brand = `<span class="nf-brand">${prefireMarkSvg("notif", 13)}${prefireWordmarkHtml()}</span>`;
  return `<div class="nf-head">${titles}${brand}</div>`;
}

function bodyHtml(data: NotifCardData, strings: NotifStrings): string {
  if (data.state === "loading") {
    return (
      '<div class="nf-skel" aria-hidden="true"><span class="nf-skel-line"></span>' +
      '<span class="nf-skel-line nf-skel-line--short"></span>' +
      '<span class="nf-skel-row"></span><span class="nf-skel-row"></span></div>' +
      `<p class="nf-note nf-note--loading">${escapeHtml(strings.loading)}</p>`
    );
  }
  const reason = data.reason.trim();
  const reasonHtml = reason
    ? `<div class="nf-reason"><i class="nf-reason-label">${escapeHtml(strings.reasonLabel)}</i>` +
      `<span class="nf-reason-val">${escapeHtml(reason)}</span></div>`
    : "";
  if (data.state === "not-found" || data.matches.length === 0) {
    return reasonHtml + `<p class="nf-note nf-note--empty">${escapeHtml(strings.notFound)}</p>`;
  }
  const n = String(data.matches.length);
  const note = (data.exact ? strings.exact : strings.uncertain).replace("{n}", n);
  const heading = data.matches.length === 1 ? strings.matchHeading : strings.matchesHeading;
  return (
    reasonHtml +
    `<p class="nf-note nf-note--${data.exact ? "exact" : "guess"}">${escapeHtml(note)}</p>` +
    `<div class="nf-sub">${escapeHtml(heading)}</div>` +
    `<div class="nf-list">` +
    data.matches.map((m) => matchRowHtml(m, data.locale, strings)).join("") +
    `</div>`
  );
}

function renderPopover(pop: HTMLElement, data: NotifCardData, strings: NotifStrings): void {
  pop.setAttribute("aria-label", ariaLabel(data, strings));
  pop.innerHTML = headHtml(data, strings) + bodyHtml(data, strings);
}

const cards = new WeakMap<
  HTMLElement,
  {
    data: NotifCardData;
    strings: NotifStrings;
  }
>();

let openPop: {
  host: HTMLElement;
  pop: HTMLElement;
  btn: HTMLElement;
  dispose: () => void;
} | null = null;

export function closeNotifPopover(): void {
  if (!openPop) return;
  const { host, btn } = openPop;
  const hadFocus = document.activeElement === host;
  openPop.dispose();
  host.remove();
  openPop = null;
  btn.setAttribute("aria-expanded", "false");
  if (hadFocus && btn.isConnected) btn.focus();
}

function placePopover(pop: HTMLElement, btn: HTMLElement): void {
  const r = btn.getBoundingClientRect();
  const w = pop.offsetWidth || 296;
  const h = pop.offsetHeight;
  const left = Math.min(Math.max(r.left, 8), Math.max(8, window.innerWidth - 8 - w));
  let top = r.bottom + 6;
  if (top + h > window.innerHeight - 8) {
    top = Math.max(8, r.top - 6 - h);
  }
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function openNotifPopover(btn: HTMLElement, data: NotifCardData, strings: NotifStrings): void {
  closeNotifPopover();
  document.getElementById(NOTIF_POPOVER_ID)?.remove();

  const host = document.createElement("div");
  host.id = NOTIF_POPOVER_ID;
  host.setAttribute(NOTIF_ATTR, "");

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = POP_CSS + PREFIRE_BRAND_CSS;

  const pop = document.createElement("div");
  pop.className = "nf-pop";
  pop.setAttribute("role", "dialog");
  renderPopover(pop, data, strings);
  shadow.append(style, pop);
  document.body.appendChild(host);

  const reposition = (): void => {
    if (!btn.isConnected) {
      closeNotifPopover();
      return;
    }
    placePopover(pop, btn);
  };
  reposition();
  pop.tabIndex = -1;
  pop.focus();
  btn.setAttribute("aria-expanded", "true");

  const onKeydown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") closeNotifPopover();
  };

  const onDocClick = (e: MouseEvent): void => {
    const path: EventTarget[] = typeof e.composedPath === "function" ? e.composedPath() : [];
    for (const n of path) {
      if (n instanceof Element && n.hasAttribute(NOTIF_ATTR)) return;
    }
    const t = e.target;
    if (t instanceof Element && t.closest(`[${NOTIF_ATTR}]`)) return;
    closeNotifPopover();
  };
  document.addEventListener("keydown", onKeydown);
  document.addEventListener("click", onDocClick);
  document.addEventListener("scroll", reposition, { capture: true, passive: true });
  window.addEventListener("resize", reposition, { passive: true });
  openPop = {
    host,
    pop,
    btn,
    dispose: () => {
      document.removeEventListener("keydown", onKeydown);
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("scroll", reposition, { capture: true });
      window.removeEventListener("resize", reposition);
    },
  };
}

function applyButton(btn: HTMLElement, data: NotifCardData, strings: NotifStrings): void {
  btn.setAttribute("aria-label", ariaLabel(data, strings));
  btn.setAttribute("data-state", data.state);
  btn.innerHTML = `${svgIcon(CROSSHAIR_PATHS, 11)}<span class="nf-btn-t">${escapeHtml(strings.btn)}</span>`;
}

function buttonIn(row: HTMLElement): HTMLElement | null {
  const host = row.querySelector<HTMLElement>(`[${NOTIF_ATTR}]`);
  return host?.shadowRoot?.querySelector<HTMLElement>(".nf-btn") ?? null;
}

export function mountNotifButton(row: HTMLElement, data: NotifCardData, strings: NotifStrings): void {
  if (row.querySelector(`[${NOTIF_ATTR}]`)) return;
  const host = document.createElement("span");
  host.setAttribute(NOTIF_ATTR, "");
  host.style.display = "inline-flex";
  host.style.verticalAlign = "middle";
  host.style.marginLeft = "8px";

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = BTN_CSS;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "nf-btn";
  btn.setAttribute("aria-haspopup", "dialog");
  btn.setAttribute("aria-expanded", "false");
  applyButton(btn, data, strings);
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (openPop && openPop.btn === btn) {
      closeNotifPopover();
      return;
    }
    const card = cards.get(btn);
    if (!card) return;
    openNotifPopover(btn, card.data, card.strings);
  });
  shadow.append(style, btn);
  cards.set(btn, { data, strings });
  notifRowAnchorSlot(row).appendChild(host);
}

export function updateNotifButton(row: HTMLElement, data: NotifCardData, strings: NotifStrings): void {
  const btn = buttonIn(row);
  if (!btn) {
    mountNotifButton(row, data, strings);
    return;
  }
  cards.set(btn, { data, strings });
  applyButton(btn, data, strings);
  if (openPop && openPop.btn === btn) {
    renderPopover(openPop.pop, data, strings);
    placePopover(openPop.pop, btn);
  }
}

export function clearNotifUi(): void {
  closeNotifPopover();
  document.querySelectorAll(`[${NOTIF_ATTR}]`).forEach((e) => e.remove());
}

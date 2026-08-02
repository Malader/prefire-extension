/**
 * "Have we met?", a badge on a player's card in the room, plus a popover
 * breaking the encounters down: together vs against, the win-loss record for
 * each, and the list of shared matches linking back to their rooms.
 *
 * The POPOVER speaks Prefire's panel language: tokens from overlay.css, tiles
 * built on the stat-row idiom (one card with solid dividers rather than two
 * islands), numbers set in a monospaced face with tabular figures, uppercase
 * labels, and the panel's layered shadow. Which side of a match someone was on
 * is carried by an ally/enemy colour pair, matching the team toggle, which
 * leaves green and red to mean the match result and nothing else.
 *
 * The data arrives ready-made as an HwmSummary, so this module is only DOM on
 * top of the card. No chrome.* APIs and no i18n module: every string comes
 * through HwmStrings, which keeps this testable as a pure renderer.
 *
 * There is exactly ONE popover per document: clicking a button toggles it,
 * clicking another button reopens it with that button's data, and Escape or a
 * click outside closes it. Its listeners (document keydown and click, window
 * scroll and resize) exist only while the popover is open and are removed on
 * close, otherwise FACEIT's client-side navigation would accumulate dangling
 * handlers.
 */

import { escapeHtml } from "../../shared/sanitize";
import { prefireMarkSvg } from "../shared/brand";
import { STREAK_ATTR } from "../shared/injected-attrs";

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
  withRecord: { wins: number; losses: number };
  againstRecord: { wins: number; losses: number };
  /** Sorted newest first. */
  matches: HwmMatchRef[];
}

export interface HwmStrings {
  /** "Shared matches with {name}", {name} is substituted here via replace. */
  ariaFor: string;
  withLabel: string;
  againstLabel: string;
  /** The noun for `total`, already in the right grammatical form. The number
   *  and the word are separate elements in the header (a monospaced figure next
   *  to an uppercase micro-label), so the caller inflects it from summary.total
   *  rather than passing a "{n} matches" template. */
  totalLabel: string;
  /** "{pct}% wins", the aria-label of the win/loss bar. */
  winRate: string;
  /** Relative time under 60 seconds. */
  now: string;
  /** Relative-time templates with an {n} placeholder. */
  agoMin: string;
  agoHour: string;
  agoDay: string;
  agoWeek: string;
  agoMonth: string;
}

export const HWM_ATTR = "data-prefire-hwm";
export const HWM_POPOVER_ID = "prefire-hwm-popover";

// lucide `handshake` / `swords` / `arrow-up-right`, with the paths taken
// verbatim from lucide.
const HANDSHAKE_PATHS =
  '<path d="m11 17 2 2a1 1 0 1 0 3-3"/>' +
  '<path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"/>' +
  '<path d="m21 3 1 11h-2"/>' +
  '<path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/>' +
  '<path d="M3 4h8"/>';
const SWORDS_PATHS =
  '<polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/>' +
  '<line x1="13" x2="19" y1="19" y2="13"/>' +
  '<line x1="16" x2="20" y1="16" y2="20"/>' +
  '<line x1="19" x2="21" y1="21" y2="19"/>' +
  '<polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5"/>' +
  '<line x1="5" x2="9" y1="14" y2="18"/>' +
  '<line x1="7" x2="4" y1="17" y2="20"/>' +
  '<line x1="3" x2="5" y1="19" y2="21"/>';
const ARROW_PATHS = '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>';

function svgIcon(paths: string, size: number, cls = ""): string {
  return (
    `<svg${cls ? ` class="${cls}"` : ""} xmlns="http://www.w3.org/2000/svg"` +
    ` width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"` +
    ' stroke="currentColor" stroke-width="2" stroke-linecap="round"' +
    ` stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
  );
}

// The badge pill sits INLINE right after the nickname rather than as an
// absolutely positioned overlay, because the overlay position landed exactly on
// top of the strip banner in the card header. The overlay variant stays as a
// fallback for cards where the nickname leaf node could not be found.
const BADGE_CSS = `
:host { all: initial; }
.hwm-btn {
  display:inline-flex; align-items:center; gap:4px;
  background:rgba(31,31,34,.85);
  -webkit-backdrop-filter:blur(4px); backdrop-filter:blur(4px);
  border:1px solid #3a3a40; border-radius:3px; padding:2px 6px;
  color:#fff; cursor:pointer;
  font-family:'Play',system-ui,sans-serif; font-size:11px; font-weight:700;
  line-height:1;
  font-variant-numeric:tabular-nums;
  -webkit-font-smoothing:antialiased;
  transition-property:background-color, transform;
  transition-duration:.12s; transition-timing-function:ease;
}
.hwm-btn:hover { background:rgba(44,44,49,.92); }
.hwm-btn:active { transform:scale(0.96); }
.hwm-btn:focus-visible { outline:2px solid #ffa161; outline-offset:2px; }
.hwm-btn--overlay { position:absolute; top:2px; left:96px; z-index:6; }
.hwm-btn svg { display:block; }
@media (prefers-reduced-motion: reduce){ .hwm-btn { transition:none; } }
`;

// The popover is a miniature of the Prefire overlay. Token values are repeated
// as literals here, because a shadow root is isolated from the shell variables.
const POP_CSS = `
:host { all: initial; }
.hwm-pop {
  position:fixed; width:268px; max-height:calc(100vh - 16px);
  background:#131313; border:1px solid rgba(255,255,255,.12); border-radius:12px;
  /* The panel's layered shadow: contact layer, mid layer, far layer. */
  box-shadow:
    0 1px 2px rgba(0,0,0,.3),
    0 8px 24px rgba(0,0,0,.4),
    0 24px 60px rgba(0,0,0,.55);
  z-index:2147483647;
  font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;
  color:#fff; overflow:hidden; display:flex; flex-direction:column;
  -webkit-font-smoothing:antialiased;
}
.hwm-pop svg { display:block; flex:none; }
/* Numbers are monospaced with tabular figures, as in every Prefire metric. */
.hwm-total, .hwm-num, .hwm-rec, .hwm-wl, .hwm-ago {
  font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;
  font-variant-numeric:tabular-nums; letter-spacing:-.02em;
}
.hwm-head {
  padding:10px 12px; display:flex; gap:8px; align-items:center;
  background:#1c1c1c; border-bottom:1px solid rgba(255,255,255,.06);
}
.hwm-name {
  font-size:13px; font-weight:650; letter-spacing:-.01em; min-width:0;
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
}
.hwm-tot { margin-left:auto; display:flex; align-items:baseline; gap:5px; flex:none; }
.hwm-total { font-size:13px; font-weight:600; }
.hwm-total-label {
  font-style:normal; font-size:9px; font-weight:700; text-transform:uppercase;
  letter-spacing:.11em; color:#7d7d7d;
}
/* The stat-row idiom: one card with solid dividers. */
.hwm-stats {
  display:grid; grid-template-columns:1fr 1fr; margin:12px 12px 11px;
  background:#1c1c1c; border:1px solid rgba(255,255,255,.06); border-radius:10px;
  overflow:hidden;
}
.hwm-stat {
  padding:9px 11px 10px; border-right:1px solid rgba(255,255,255,.06);
  display:flex; flex-direction:column; gap:3px;
}
.hwm-stat:last-child { border-right:none; }
.hwm-num { font-size:17px; font-weight:600; line-height:1.05; }
/* Which side they were on: ally or enemy, matching the team toggle. */
.hwm-num--with { color:#4aa3ff; }
.hwm-num--against { color:#ff5500; }
.hwm-label {
  display:flex; align-items:center; gap:5px;
  font-size:9.5px; font-weight:600; text-transform:uppercase; letter-spacing:.1em;
  color:#a3a3a3;
}
.hwm-label svg { opacity:.75; }
.hwm-rec { font-size:10.5px; font-weight:600; color:#7d7d7d; margin-top:1px; }
.hwm-rec .w { color:#00d563; }
.hwm-rec .l { color:#e63946; }
/* The bar shows the whole played volume: a green win share plus a red loss
   share. With only a win share, 0W 1L read as an empty track. */
.hwm-bar {
  display:flex; height:3px; background:#2f2f2f; border-radius:999px;
  overflow:hidden; margin-top:4px;
}
.hwm-bar--na { background:#252525; }
.hwm-bar-win { height:100%; background:#00d563; }
.hwm-bar-loss { height:100%; background:#e63946; }
.hwm-list { max-height:196px; overflow-y:auto; }
.hwm-list::-webkit-scrollbar { width:4px; }
.hwm-list::-webkit-scrollbar-thumb { background:rgba(255,255,255,.12); border-radius:999px; }
.hwm-row {
  display:grid; grid-template-columns:auto auto 1fr auto auto; gap:8px;
  align-items:center; padding:7px 12px; position:relative;
  border-top:1px solid rgba(255,255,255,.06);
  text-decoration:none; color:inherit;
  transition:background-color .12s linear;
}
/* The orange rail and the outward arrow appear under the cursor; at rest the
   row stays quiet. */
.hwm-row::before {
  content:""; position:absolute; left:0; top:0; bottom:0; width:2px;
  background:#ff5500; opacity:0; transition:opacity .12s linear;
}
.hwm-row:hover { background:rgba(255,255,255,.04); }
.hwm-row:hover::before, .hwm-row:focus-visible::before { opacity:1; }
.hwm-row:hover .hwm-arr, .hwm-row:focus-visible .hwm-arr { opacity:.85; }
.hwm-row:focus-visible { outline:2px solid #ffa161; outline-offset:-2px; }
.hwm-wl {
  width:19px; height:18px; border-radius:5px; font-size:10px; font-weight:700;
  display:inline-flex; align-items:center; justify-content:center;
}
.hwm-wl--win { background:rgba(0,213,99,.14); color:#00d563; }
.hwm-wl--loss { background:rgba(230,57,70,.14); color:#e63946; }
.hwm-wl--na { background:#252525; color:#7d7d7d; }
.hwm-rel { display:inline-flex; }
.hwm-rel--with { color:#4aa3ff; }
.hwm-rel--against { color:#ff5500; }
.hwm-map {
  font-size:12.5px; color:#ebebeb; min-width:0;
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
}
.hwm-ago { font-size:10px; font-weight:500; color:#7d7d7d; }
.hwm-arr { color:#a3a3a3; opacity:0; transition:opacity .12s linear; }
@media (prefers-reduced-motion: reduce){
  .hwm-row, .hwm-row::before, .hwm-arr { transition:none; }
}
`;

/**
 * Relative time from endTime to now. endTime may be an ISO string OR an epoch
 * value, and the backend sends both seconds and milliseconds (a number below
 * 1e12 is seconds). An invalid value yields an empty string rather than "NaNh".
 */
function relTime(endTime: string, strings: HwmStrings): string {
  const raw = String(endTime).trim();
  let ms: number;
  const num = Number(raw);
  if (raw !== "" && Number.isFinite(num)) {
    ms = num < 1e12 ? num * 1000 : num;
  } else {
    ms = Date.parse(raw);
  }
  if (!Number.isFinite(ms)) return "";
  // The suffixes arrive as strings: hard-coded ones were showing up in the
  // English UI as well.
  const fmt = (tpl: string, n: number): string => tpl.replace("{n}", String(n));
  const s = Math.floor(Math.max(0, Date.now() - ms) / 1000);
  if (s < 60) return strings.now;
  const m = Math.floor(s / 60);
  if (m < 60) return fmt(strings.agoMin, m);
  const h = Math.floor(m / 60);
  if (h < 24) return fmt(strings.agoHour, h);
  const d = Math.floor(h / 24);
  if (d < 7) return fmt(strings.agoDay, d);
  if (d < 30) return fmt(strings.agoWeek, Math.floor(d / 7));
  return fmt(strings.agoMonth, Math.floor(d / 30));
}

function statTileHtml(
  kind: HwmRelation,
  count: number,
  label: string,
  rec: { wins: number; losses: number },
  winRateTpl: string,
): string {
  const played = rec.wins + rec.losses;
  // The win/loss line is always present, "0W 0L" included: the tiles sit side
  // by side, and a gap in one of them broke the symmetry worse than an honest
  // zero does.
  const recHtml =
    `<div class="hwm-rec"><span class="w">${rec.wins}W</span> ` +
    `<span class="l">${rec.losses}L</span></div>`;
  // The bar is built from BOTH shares, so 0W 1L is solid red rather than an
  // empty track, which is what a lone 0% win share used to draw. With no known
  // outcomes at all it stays grey.
  const winPct = played > 0 ? Math.round((rec.wins / played) * 100) : 0;
  const barHtml =
    played > 0
      ? `<div class="hwm-bar" aria-label="${escapeHtml(
          winRateTpl.replace("{pct}", String(winPct)),
        )}"><div class="hwm-bar-win" style="width:${winPct}%"></div>` +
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

// The open popover, one per document, and the teardown of its listeners.
let openPop: { host: HTMLElement; btn: HTMLElement; dispose: () => void } | null = null;

export function closeHwmPopover(): void {
  if (!openPop) return;
  openPop.dispose();
  openPop.host.remove();
  openPop = null;
}

/**
 * Positioned below the button and left-aligned to it, clamped 8px from the
 * window edges, and flipped above the button when it does not fit below. Also
 * called on scroll and resize: the button sits in the page flow while the
 * popover is fixed, so without repositioning it would drift away from it.
 */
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

function openHwmPopover(
  btn: HTMLElement,
  nickname: string,
  summary: HwmSummary,
  strings: HwmStrings,
): void {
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
    statTileHtml("against", summary.againstCount, strings.againstLabel, summary.againstRecord, strings.winRate) +
    "</div>" +
    `<div class="hwm-list">${summary.matches.map((m) => rowHtml(m, strings)).join("")}</div>`;
  shadow.append(style, pop);
  document.body.appendChild(host);

  const reposition = (): void => placePopover(pop, btn);
  reposition();

  const onKeydown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") closeHwmPopover();
  };
  // A click outside closes the popover. Clicks on the extension's own hosts
  // (any badge, or the popover itself) are ignored here, since the button's own
  // toggle handles them; events from a shadow root are retargeted to the host,
  // so checking for the marker along the composed path is enough.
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
  window.addEventListener("scroll", reposition, { passive: true });
  window.addEventListener("resize", reposition, { passive: true });

  openPop = {
    host,
    btn,
    dispose: () => {
      document.removeEventListener("keydown", onKeydown);
      document.removeEventListener("click", onDocClick);
      window.removeEventListener("scroll", reposition);
      window.removeEventListener("resize", reposition);
    },
  };
}

/** The leaf element of a card holding the nickname text. The comparison is
 *  case-INsensitive, matching the finders that located the card: nickname case
 *  differs between the API and the DOM, and a case-sensitive miss would fall
 *  back to the overlay variant and its layout collision. For players who
 *  anonymise their nickname, the visible pseudonym arrives here. Exported
 *  because the region flag and streak badge anchor off the same finder
 *  (nick-badges.ts). */
export function nickLeaf(card: HTMLElement, nickname: string): HTMLElement | null {
  const target = nickname.trim().toLowerCase();
  if (!target) return null;
  for (const el of Array.from(
    card.querySelectorAll<HTMLElement>("span,div,h5,h6,p,a,strong"),
  )) {
    if (el.childElementCount !== 0) continue;
    if ((el.textContent ?? "").trim().toLowerCase() === target) return el;
  }
  return null;
}

/**
 * Mount the badge on a player's card. Idempotent: calling it again for the same
 * card is a no-op, since the room's update ticks call mount on every pass. With
 * a total of 0 it does not mount at all, as an empty "0" badge is only noise.
 *
 * Placement: inline directly AFTER the nickname, the one spot on the card where
 * the badge is guaranteed to cover nothing. The top is taken by the strip, the
 * bottom by the stats block, and the avatar corners by FACEIT's own markers.
 * With no nickname leaf found, it falls back to an overlay.
 */
export function mountHwmBadge(
  card: HTMLElement,
  nickname: string,
  summary: HwmSummary,
  strings: HwmStrings,
): void {
  if (card.querySelector(`[${HWM_ATTR}]`)) return;
  if (summary.total <= 0) return;

  const host = document.createElement("span");
  host.setAttribute(HWM_ATTR, "");
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = BADGE_CSS;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "hwm-btn";
  btn.setAttribute("aria-haspopup", "dialog");
  btn.setAttribute("aria-label", strings.ariaFor.replace("{name}", nickname));
  btn.innerHTML = `${svgIcon(HANDSHAKE_PATHS, 13)}<span class="hwm-n">${summary.total}</span>`;
  btn.addEventListener("click", (e) => {
    // A player card on FACEIT is clickable and navigates to the profile, so a
    // click on the badge must neither navigate nor reach the document-level
    // "click outside" handler.
    e.preventDefault();
    e.stopPropagation();
    if (openPop && openPop.btn === btn) {
      closeHwmPopover();
    } else {
      openHwmPopover(btn, nickname, summary, strings);
    }
  });

  shadow.append(style, btn);

  let anchor = nickLeaf(card, nickname);
  // If a streak badge already sits right after the nickname, go AFTER it, so
  // the order stays nickname → streak → "have we met".
  if (anchor?.nextElementSibling?.hasAttribute(STREAK_ATTR)) {
    anchor = anchor.nextElementSibling as HTMLElement;
  }
  if (anchor?.parentElement) {
    host.style.display = "inline-flex";
    host.style.verticalAlign = "middle";
    host.style.marginLeft = "6px";
    anchor.insertAdjacentElement("afterend", host);
    return;
  }

  // The fallback overlay is positioned absolutely against the card, so a
  // statically positioned card needs its own containing block. A card that is
  // already positioned is left alone (FACEIT uses both relative and absolute).
  // The empty-string check is for happy-dom, which sometimes fails to resolve
  // the default; a real browser never returns an empty value here.
  const pos = getComputedStyle(card).position;
  if (pos === "static" || pos === "") {
    card.style.position = "relative";
  }
  btn.classList.add("hwm-btn--overlay");
  // Appended LAST so the stacking order against neighbouring injected nodes
  // stays predictable.
  card.appendChild(host);
}

/** Full teardown for the room: every badge, plus the popover and its listeners. */
export function clearHwmUi(): void {
  closeHwmPopover();
  document.querySelectorAll(`[${HWM_ATTR}]`).forEach((e) => e.remove());
}

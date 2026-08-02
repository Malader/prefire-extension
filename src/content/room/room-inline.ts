// Inline layer: a compact per-player strip added to each roster row, carrying
// FACEIT stats, the scout indicator derived from match demos, and a link to the
// full panel. DOM-agnostic: the caller supplies getRow() to locate each
// player's row, so the same component works in tests and on a live page.

import { AGG_METER_CSS, aggMeterHtml } from "../../render/agg-meter";
import {
  INLINE_ATTR as STRIP_ATTR,
  INLINE_STATS_ATTR as STATS_ATTR,
} from "../shared/injected-attrs";
import { escapeAttr, escapeHtml } from "../../shared/sanitize";
import { t } from "../../shared/i18n";
import type { ProfileStatus } from "../../shared/api-types";
import { formatMatchesTotal, type RecentStats } from "./recent-stats";

export interface InlineScout {
  /** opening aggression 0..1, or null when no demo profile yet. */
  agg: number | null;
  hasData: boolean;
  /** how many of the player's matches on this map were analysed for the
   *  aggression stat (sample size / confidence). null when unknown. */
  matches?: number | null;
  /** Read-time profile status: only `empty` reads as "no data"; a `building`
   *  profile with no aggression yet reads as still being built. */
  status?: ProfileStatus;
  /** The player's demos are still being parsed. */
  pending?: number | null;
}

/** Recommended sample size for a confident aggression profile. */
export const SCOUT_WINDOW = 20;

/** Window the stats block advertises while the numbers are still loading,
 *  the API only ever serves 30 (any other `limit` is rejected). */
const DEFAULT_STATS_SAMPLE = 30;

export interface InlinePlayer {
  player_id: string;
  nickname: string;
  faction: "faction1" | "faction2";
  kd?: number | string | null;
  winrate?: number | string | null;
  recent?: string[] | null; // ["1","0",...] win/loss
  elo?: number | null;
  level?: number | null;
  /** Avatar URL from the FACEIT match API (available immediately, no DOM wait). */
  avatar?: string | null;
  scout?: InlineScout;
  /** Last-N FACEIT stats row (matches/WR/K-D/ADR/RWS/rating). undefined =
   *  not fetched, null = fetched but empty/unavailable. */
  stats?: RecentStats | null;
  /** The stats feature is on and this player's numbers are still loading,
   *  render the block with dashes so the card never jumps when they land. */
  statsPending?: boolean;
}

export interface RoomInlineConfig {
  /** Locate the player's roster row/card (used for idempotency + scoping). */
  getRow: (p: InlinePlayer) => HTMLElement | null;
  /**
   * Optional: within the row, locate the node to insert the chip AFTER (e.g.
   * the nickname). When omitted or it returns null, the chip is appended to the
   * row instead.
   */
  getAnchor?: (p: InlinePlayer, row: HTMLElement) => HTMLElement | null;
  /** Open the detailed panel for a player. */
  onDetails: (playerId: string) => void;
  /** Open the tactical map (CT/T movement + utility) for a player in the room panel. */
  onMap?: (p: InlinePlayer) => void;
}

const CSS = `
:host { all: initial; }
.il {
  --orange:#ff5500; --orange-strong:#ff6a1f; --red:#e63946; --success:#00d563;
  --warn:#ffb800; --info:#4aa3ff; --muted:#a3a3a3; --muted-2:#7d7d7d;
  --surface:#1c1c1c; --line:rgba(255,255,255,.14); --ink:#fff; --focus:#ffa161;
  display:inline-flex; align-items:center; gap:8px; vertical-align:middle;
  font-family:'Play',system-ui,sans-serif; font-size:11px; font-weight:400; color:var(--ink);
  white-space:nowrap; line-height:1;
  font-variant-numeric:tabular-nums; -webkit-font-smoothing:antialiased;
  background:#1c1c1c; border:1px solid rgba(255,255,255,.1); border-radius:9px;
  padding:4px 5px 4px 9px; box-shadow:0 3px 9px rgba(0,0,0,.45);
}
.il .scout { display:inline-flex; align-items:center; line-height:1; }
/* Only 400 and 700: the Play font ships no other weights. */
.il .scout.nodata { color:var(--muted-2); font-weight:400; font-size:10.5px; }
.il .scout.building { color:var(--info); font-weight:400; font-size:10.5px; }
.il .conf {
  display:inline-flex; align-items:center; gap:3px; line-height:1;
  font-size:10px; font-weight:400; color:var(--muted-2);
  padding-left:8px; border-left:1px solid rgba(255,255,255,.1);
}
.il .conf .lbl { font-weight:400; }
.il .conf.ok { color:var(--success); }
.il .conf.mid { color:var(--warn); }
.il .conf.low { color:var(--muted-2); }
.il .more {
  all:unset; cursor:pointer; display:inline-flex; align-items:center; gap:3px;
  padding:4px 10px; border-radius:999px; background:var(--orange); color:#000;
  font-weight:700; font-size:10.5px; line-height:1;
  transition:background-color .15s linear, transform .12s ease;
}
.il .more:hover { background:var(--orange-strong); }
.il .more:active { transform:scale(0.96); }
.il .more:focus-visible { outline:2px solid var(--focus); outline-offset:2px; }
.il .mapbtn {
  all:unset; cursor:pointer; display:inline-flex; align-items:center; gap:3px;
  padding:4px 9px; border-radius:999px; line-height:1;
  background:transparent; color:var(--orange); border:1px solid rgba(255,85,0,.55);
  font-weight:700; font-size:10.5px;
  transition:background-color .15s linear, color .15s linear, transform .12s ease;
}
.il .mapbtn:hover { background:var(--orange); color:#000; }
.il .mapbtn:active { transform:scale(0.96); }
.il .mapbtn:focus-visible { outline:2px solid var(--focus); outline-offset:2px; }
.il .mapbtn svg { width:11px; height:11px; }
@media (prefers-reduced-motion: reduce){
  .il .more, .il .mapbtn { transition:none; }
}
.il .met {
  display:inline-flex; align-items:center; gap:4px; line-height:1;
  font-size:10px; font-weight:700; color:#e8e8e8;
  padding:3px 7px; border-radius:999px;
  background:rgba(74,163,255,.14); border:1px solid rgba(74,163,255,.45);
}
${AGG_METER_CSS}
`;

// Stats block appended at the BOTTOM of the roster card: a container with a
// top border, a large total-matches cell on the left, a vertical divider, and
// on the right a caption plus a grid of seven cells. Missing values render as a
// dash rather than a hidden cell, so the grid has the same shape for every
// player.
const STATS_CSS = `
:host { all: initial; }
.rs {
  --rs-text:#fff; --rs-muted:#767676; --rs-border:#ffffff0f;
  --rs-good:#6fbf73; --rs-bad:#d9534f;
  border-top:1px solid var(--rs-border);
  width:100%; color:var(--rs-text); text-transform:none;
  -webkit-user-select:none; user-select:none;
  background:#1d1d1d; border-radius:0 0 4px 4px;
  padding:4px 12px 10px; font-style:normal;
  font-family:'Play',system-ui,sans-serif; box-sizing:border-box;
  -webkit-font-smoothing:antialiased;
}
.rs *, .rs *::before, .rs *::after { box-sizing:border-box; margin:0; padding:0; }
.rs-row { align-items:stretch; display:flex; }
.rs-matches { flex:0 0 48px; justify-content:center; align-items:center; padding-top:18px; padding-right:10px; display:flex; }
.rs-divider { background:var(--rs-border); flex:0 0 1px; align-self:center; width:1px; height:28px; margin-top:18px; }
.rs-main { flex:1; min-width:0; padding-left:10px; }
.rs-header { color:var(--rs-muted); text-align:left; margin-bottom:6px; font-size:10px; font-weight:400; line-height:12px; }
.rs-grid { justify-content:space-between; gap:0 6px; display:flex; }
.rs-cell { text-align:center; flex-direction:column; align-items:center; gap:2px; min-width:0; display:flex; }
/* The font is Play, as used by FACEIT itself (Inter looked foreign at any
 * weight). Play ships only 400 and 700, and values use 400, exactly like the
 * native ELO figures on the cards. tabular-nums keeps the digits from jumping
 * as data loads in. */
.rs-value { white-space:nowrap; font-size:12px; font-weight:400; line-height:15px; font-variant-numeric:tabular-nums; }
.rs-label { color:var(--rs-muted); white-space:nowrap; font-size:9px; font-weight:400; line-height:11px; }
.rs-good { color:var(--rs-good); }
.rs-bad { color:var(--rs-bad); }
.rs-best {
  background:linear-gradient(90deg,#ff7300,#fcd92a);
  -webkit-text-fill-color:transparent; color:#0000;
  -webkit-background-clip:text; background-clip:text;
}
/* Placeholder: the same block filled with dashes, muted and pulsing. #767676
 * and no darker: at weight 400 and 0.55 opacity, a darker dash stopped being
 * readable at the bottom of the pulse. */
.rs-loading .rs-value { color:#767676; }
.rs-loading { animation:rs-pulse 1.4s ease-in-out infinite; }
@keyframes rs-pulse { 0%,100% { opacity:.55; } 50% { opacity:.85; } }
@media (prefers-reduced-motion: reduce) { .rs-loading { animation:none; } }
`;

/**
 * Value scale: red for poor, white for normal, green for good, and a gold
 * gradient for the top tier. The bounds are [below bad, below normal,
 * below good].
 */
const TIERS: Record<string, [number, number, number]> = {
  winrate: [45, 60, 70],
  kills: [12, 18, 21],
  kd: [0.85, 1.15, 1.35],
  kr: [0.62, 0.78, 0.92],
  adr: [65, 85, 95],
  rws: [8, 10.5, 12],
  rating: [0.95, 1.1, 1.2],
};

function tierClass(metric: keyof typeof TIERS, value: number): string {
  const [bad, plain, good] = TIERS[metric];
  if (value < bad) return " rs-bad";
  if (value < plain) return "";
  if (value < good) return " rs-good";
  return " rs-best";
}

const METRIC_LABELS = {
  winrate: "inline.stWinrate",
  kills: "inline.stKills",
  kd: "inline.stKd",
  kr: "inline.stKr",
  adr: "inline.stAdr",
  rws: "inline.stRws",
  rating: "inline.stRating",
} as const;

function buildStatsBlock(p: InlinePlayer): HTMLElement | null {
  const s = p.stats;
  // No data yet, but the feature is on: render the same block with dashes so
  // the space is reserved from the first paint and the card never jumps.
  if (!s && !p.statsPending) return null;
  const cell = (value: string, label: string, cls: string): string =>
    `<div class="rs-cell"><span class="rs-value${cls}">${escapeHtml(value)}</span><span class="rs-label">${escapeHtml(label)}</span></div>`;
  const dash = (label: string): string => cell("-", label, "");
  // A missing value is a dash in its OWN cell rather than a hidden column, so
  // the grid has the same shape for every player. The provisional row from the
  // bulk lifetime call fills win rate, kills and K/D instantly, and the rest
  // arrives with match-rounds.
  const metric = (
    key: "winrate" | "kills" | "kd" | "kr" | "adr" | "rws" | "rating",
    value: number | null,
    format: (v: number) => string,
  ): string =>
    cell(
      value !== null ? format(value) : "-",
      t(METRIC_LABELS[key]),
      value !== null ? tierClass(key, value) : "",
    );
  const grid: string[] = s
    ? [
        metric("winrate", s.winrate, (v) => `${v}%`),
        metric("kills", s.kills, (v) => String(v)),
        metric("kd", s.kd, (v) => v.toFixed(2)),
        metric("kr", s.kr, (v) => v.toFixed(2)),
        metric("adr", s.adr, (v) => String(v)),
        metric("rws", s.rws, (v) => v.toFixed(1)),
        metric("rating", s.rating, (v) => v.toFixed(2)),
      ]
    : [
        dash(t("inline.stWinrate")),
        dash(t("inline.stKills")),
        dash(t("inline.stKd")),
        dash(t("inline.stKr")),
        dash(t("inline.stAdr")),
        dash(t("inline.stRws")),
        dash(t("inline.stRating")),
      ];
  // The provisional row keeps the final row's caption: the figures under it
  // change to the recent-form numbers a second or two later.
  const sample = s && s.sample > 0 ? s.sample : DEFAULT_STATS_SAMPLE;
  const block = document.createElement("div");
  block.className = s ? "rs" : "rs rs-loading";
  block.setAttribute("title", t("inline.statsTitle", { n: sample }));
  block.innerHTML =
    `<div class="rs-row">` +
    `<div class="rs-matches">` +
    cell(
      s && s.matchesTotal !== null ? formatMatchesTotal(s.matchesTotal) : "-",
      t("inline.stMatches"),
      "",
    ) +
    `</div>` +
    `<div class="rs-divider"></div>` +
    `<div class="rs-main">` +
    `<div class="rs-header">${escapeHtml(t("inline.statsCaption", { n: sample }))}</div>` +
    `<div class="rs-grid">${grid.join("")}</div>` +
    `</div></div>`;
  return block;
}

function buildStrip(p: InlinePlayer, cfg: RoomInlineConfig): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "il";

  // FACEIT already shows K/D, win-rate and recent form on every roster card, so
  // the inline strip intentionally does NOT repeat them. It only surfaces our
  // unique signal, opening aggression from the parsed demos, plus the entry
  // point into the detailed scout panel.
  const hasScout = Boolean(p.scout?.hasData);
  const agg = p.scout?.agg ?? null;
  // Only a genuinely `empty` profile reads as "no data". A `building` profile
  // whose demos are still being parsed reads as still being built.
  const building = !hasScout && p.scout?.status === "building";
  let scoutInner: string;
  let scoutCls: string;
  let scoutTitle: string;
  if (hasScout) {
    scoutInner = aggMeterHtml(agg, { size: "s" });
    scoutCls = "";
    scoutTitle = t("inline.scoutTitle");
  } else if (building) {
    scoutInner = escapeHtml(t("inline.building"));
    scoutCls = "building";
    scoutTitle = t("inline.buildingTitle");
  } else {
    scoutInner = escapeHtml(t("inline.noData"));
    scoutCls = "nodata";
    scoutTitle = t("inline.noDataTitle");
  }

  // Confidence: how many of the player's matches on this map we analysed for
  // the aggression stat, out of the recommended sample (SCOUT_WINDOW = 20).
  const matches = p.scout?.matches ?? null;
  const confCls =
    matches === null
      ? "low"
      : matches >= SCOUT_WINDOW
        ? "ok"
        : matches >= SCOUT_WINDOW / 2
          ? "mid"
          : "low";
  const confTitle = t("inline.confTitle", { matches: matches ?? 0, window: SCOUT_WINDOW });
  const confHtml = hasScout
    ? `<span class="conf ${confCls}" title="${escapeAttr(confTitle)}"><span class="lbl">${escapeHtml(t("inline.confLabel"))}</span>${matches ?? 0}/${SCOUT_WINDOW}</span>`
    : "";

  const mapBtnHtml = cfg.onMap
    ? `<button class="mapbtn" type="button" title="${escapeAttr(t("inline.mapBtnTitle"))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polygon points="5 3 19 12 5 21 5 3"/></svg>${escapeHtml(t("inline.mapBtn"))}</button>`
    : "";
  // "Have we met?" lives as a BADGE on the card itself (have-we-met-ui.ts), so
  // the strip no longer has a slot for it.
  wrap.innerHTML = `
    <span class="scout ${scoutCls}" title="${escapeAttr(scoutTitle)}">${scoutInner}</span>
    ${confHtml}
    ${mapBtnHtml}
    <button class="more" type="button" title="${escapeAttr(t("inline.moreTitle"))}">${escapeHtml(t("inline.more"))}</button>
  `;
  wrap.querySelector<HTMLButtonElement>(".more")!.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    cfg.onDetails(p.player_id);
  });
  if (cfg.onMap) {
    wrap.querySelector<HTMLButtonElement>(".mapbtn")!.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      cfg.onMap!(p);
    });
  }
  return wrap;
}

/**
 * Inject the inline strip onto each player's roster row. Idempotent, skips
 * rows that already have a strip.
 */
export function mountRoomInline(players: InlinePlayer[], cfg: RoomInlineConfig): number {
  let injected = 0;
  for (const p of players) {
    const row = cfg.getRow(p);
    if (!row) continue;

    // Stats block: a continuation at the BOTTOM of the card, with its own host
    // and its own idempotency marker. Mounted AFTER the strip placement below,
    // so it is always the row's LAST element whichever branch the strip took.
    const mountStats = (): void => {
      if (row.querySelector(`[${STATS_ATTR}]`)) return;
      const statsBlock = buildStatsBlock(p);
      if (!statsBlock) return;
      const statsHost = document.createElement("div");
      statsHost.setAttribute(STATS_ATTR, "1");
      statsHost.style.display = "block";
      statsHost.style.width = "100%";
      const statsShadow = statsHost.attachShadow({ mode: "open" });
      const statsStyle = document.createElement("style");
      statsStyle.textContent = STATS_CSS;
      statsShadow.append(statsStyle, statsBlock);
      row.appendChild(statsHost);
    };

    if (row.querySelector(`[${STRIP_ATTR}]`)) {
      mountStats();
      continue;
    }
    const host = document.createElement("span");
    host.setAttribute(STRIP_ATTR, "1");
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CSS;
    shadow.appendChild(style);
    shadow.appendChild(buildStrip(p, cfg));

    // Place the chip on its OWN line directly under the nickname so it never
    // overlaps FACEIT's native level and K/D badges, which sit on the name
    // line. Insert it as a block after the nickname's line container; if that
    // container is absent, fall back to inline-after-anchor, then to appending
    // at the row root.
    const anchor = cfg.getAnchor?.(p, row) ?? null;
    // Preferred (FACEIT): mount the chip as a banner on its OWN line at the top
    // of the card, above the avatar/nickname, so it never overlaps the native
    // level / K-D badges nor covers the nickname. The player content lives in a
    // `ListContentPlayer__Body`, so we insert the banner just before it.
    const body = row.querySelector<HTMLElement>('[class*="ListContentPlayer__Body"]');
    if (body && body.parentElement && row.contains(body)) {
      // Full-width but TRANSPARENT host; the visible plate (.il) stays compact
      // and is centered via text-align, no stretched background.
      host.style.display = "block";
      host.style.width = "100%";
      // A little lower (descend from the very top) and snug to the nickname row.
      host.style.margin = "4px 0 1px";
      host.style.textAlign = "center";
      // The avatar sits lower in the card but is `overflow:visible` and comes
      // AFTER us in the DOM, so it paints over the banner. Lift the banner into
      // its own stacking context so it stays a clean tab on top.
      host.style.position = "relative";
      host.style.zIndex = "5";
      body.parentElement.insertBefore(host, body);
    } else if (anchor && row.contains(anchor) && anchor.parentElement) {
      // Inline right after the nickname (non-FACEIT surfaces / unit tests).
      host.style.display = "inline-flex";
      host.style.verticalAlign = "middle";
      anchor.parentElement.insertBefore(host, anchor.nextSibling);
    } else {
      host.style.display = "inline-flex";
      host.style.verticalAlign = "middle";
      row.appendChild(host);
    }
    mountStats();
    injected++;
  }
  return injected;
}

export function clearRoomInline(): void {
  document.querySelectorAll(`[${STRIP_ATTR}]`).forEach((e) => e.remove());
  document.querySelectorAll(`[${STATS_ATTR}]`).forEach((e) => e.remove());
}

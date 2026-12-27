import {
  INLINE_ATTR as STRIP_ATTR,
  INLINE_STATS_ATTR as STATS_ATTR,
  PREVIOUS_ELO_ATTR,
  PREVIOUS_ELO_STYLE_ID,
} from "../shared/injected-attrs";
import { escapeAttr, escapeHtml } from "../../shared/sanitize";
import { getLanguage, t } from "../../shared/i18n";
import { formatMatchesTotal, type RecentStats } from "./recent-stats";
import type { SeasonPeak } from "./season-peak";
import type { PreviousSeasonRating } from "./faceit-internal-api";
import { levelForElo } from "./team-aggregate";
import { LEVEL_RING_CSS, levelRingHtml } from "../../render/level-ring";
import { accountAgeLabel, accountAgeTier, type RecentForm } from "./recent-form";
import {
  ACTIVITY_PATHS,
  CALENDAR_PATHS,
  svgIcon,
  TREND_DOWN_PATHS,
  TREND_UP_PATHS,
} from "../shared/lucide";
import { buildFormChip, clearFormUi, syncFormPopover, FORM_CSS } from "./form-plate";
import { tierClass } from "./stat-tiers";
import { FONT_SANS } from "../../shared/fonts";

const DEFAULT_STATS_SAMPLE = 30;

export interface InlinePlayer {
  player_id: string;
  nickname: string;
  faction: "faction1" | "faction2";
  kd?: number | string | null;
  winrate?: number | string | null;
  recent?: string[] | null;
  elo?: number | null;
  level?: number | null;
  avatar?: string | null;
  stats?: RecentStats | null;
  statsPending?: boolean;
  steamId64?: string;
  steamHours?: number;
  form?: RecentForm | null;
  accountAgeDays?: number | null;
  activatedAt?: string | null;
  seasonPeak?: SeasonPeak | null;
  seasonPeakPending?: boolean;
}

export interface RoomInlineConfig {
  getRow: (p: InlinePlayer) => HTMLElement | null;
  getAnchor?: (p: InlinePlayer, row: HTMLElement) => HTMLElement | null;
  onMap?: (p: InlinePlayer) => void;
  previousRating?: (playerId: string) => PreviousSeasonRating | null;
}
const CSS = `
:host { all: initial; container-type:inline-size; }

.ilrow {
  display:flex; align-items:center; flex-wrap:wrap; justify-content:space-between;
  gap:4px 6px; width:100%; min-height:24px; box-sizing:border-box;
  padding:0 10px 0 var(--pf-avatar-pad, 10px);
}
.il {
  --orange:var(--pf-accent, #ff4b00); --ink:#f1f1f1;
  display:inline-flex; align-items:center; gap:6px; flex:none;
  font:700 11px/16px ${FONT_SANS}; color:var(--ink); text-transform:uppercase;
  white-space:nowrap; -webkit-font-smoothing:antialiased;
}
.il:only-child { margin-left:auto; }
.il .mapbtn {
  all:unset; position:relative; box-sizing:border-box; cursor:pointer;
  display:inline-flex; align-items:center; justify-content:center; gap:5px;
  height:24px; padding:0 9px; border-radius:4px;
  background:var(--orange); color:var(--pf-accent-ink, var(--ink)); font:inherit; text-transform:inherit;
  transition:background-color .12s, transform .12s;
}
.il .mapbtn:hover { background:var(--pf-accent-hover, #ff611f); }
.il .mapbtn svg { width:13px; height:13px; flex:none; }
.il button:active { transform:scale(.97); }
.il button:focus-visible { outline:2px solid var(--pf-accent-text, #ff864f); outline-offset:2px; }

.il .mapbtn::after { content:""; position:absolute; inset:-5px 0; }
@media (prefers-reduced-motion: reduce) {
  .il .mapbtn { transition:none; }
}

${FORM_CSS}

@container (min-width:280px) {
  .ilrow { flex-wrap:nowrap; }
  .ilrow .fc { flex:0 1 auto; min-width:0; }
  .ilrow .fc span { overflow:hidden; text-overflow:ellipsis; }
  .ilrow .fc .per { flex-shrink:4; }
}
@container (max-width:389px) {
  .ilrow .fc .per[data-short] { font-size:0; flex:none; }
  .ilrow .fc .per[data-short]::after { content:attr(data-short); font-size:10px; }
  .ilrow .il button { padding-inline:7px; }
}
@container (max-width:339px) {
  .ilrow .fc .per { display:none; }
  .ilrow { padding-right:6px; }
}
@container (max-width:299px) {
  .il .mapbtn .label { display:none; }
  .il .mapbtn { min-width:28px; }
}
`;

const STATS_CSS = `
:host { all: initial; container-type:inline-size; }
.rs {
  display:grid;
  grid-template-columns:minmax(48px,max-content) 1px minmax(0,1fr) max-content;
  --rs-text:#f1f1f1; --rs-muted:#a7a7a7; --rs-border:rgba(241,241,241,.08);
  --rs-good:#6fbf73; --rs-bad:#d9534f;
  border-top:1px solid var(--rs-border);
  width:100%; color:var(--rs-text); text-transform:none;
  -webkit-user-select:none; user-select:none;
  background:#1e1e1e; border-radius:0 0 4px 4px;
  padding:5px 12px 9px; font-style:normal;
  font-family:${FONT_SANS}; box-sizing:border-box;
  -webkit-font-smoothing:antialiased;
}
.rs *, .rs *::before, .rs *::after { box-sizing:border-box; margin:0; padding:0; }

.rs-bare { padding-bottom:8px; }
.rs-bare .rs-header, .rs-bare .rs-steam { margin-bottom:0; }
.rs-row, .rs-main { display:contents; }
.rs-matches { grid-area:1 / 1 / 3 / 2; justify-content:center; align-items:center; padding-top:18px; padding-right:10px; display:flex; }
.rs-divider { grid-area:1 / 2 / 3 / 3; background:var(--rs-border); align-self:center; width:1px; height:28px; margin-top:18px; }

.rs-steam {
  grid-area:1 / 4; display:flex; align-items:center; gap:5px; height:14px;
  margin:0 0 5px 10px; color:#d5d9de; font-size:11px; font-weight:650;
  font-variant-numeric:tabular-nums; white-space:nowrap;
}
.rs-steam-profile {
  position:relative; display:inline-flex; align-items:center; justify-content:center;
  color:#ccc; border-radius:50%; cursor:pointer;
}
.rs-steam-profile::after { content:""; position:absolute; inset:-5px; }
.rs-steam-profile:hover { color:#ff6a2b; }
.rs-steam-profile:focus-visible { outline:2px solid #ffa161; outline-offset:2px; }
.rs-steam-profile svg { display:block; width:15px; height:15px; }
@container (max-width:375px) {
  .rs:has(.rs-steam) .rs-header { gap:6px; }
  .rs:has(.rs-steam) .rs-caption[data-short] { font-size:0; }
  .rs:has(.rs-steam) .rs-caption[data-short]::after { content:attr(data-short); font-size:10px; }
  .rs .rs-steam { margin-left:6px; }
}
@container (max-width:329px) {
  .rs:has(.rs-steam) .rs-caption[data-short]::after { content:attr(data-sample); }
  .rs:has(.rs-steam) .rs-age { gap:2px; }
  .rs:has(.rs-steam) .rs-header { padding-left:6px; }
}

.rs-header {
  grid-area:1 / 3; min-width:0; padding-left:10px;
  color:var(--rs-muted); margin-bottom:5px; height:14px;
  font-size:10px; font-weight:700; line-height:12px;
  display:flex; align-items:center; gap:10px;
}

.rs-caption {
  flex:1 1 auto; min-width:0;
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
}

.rs-age {
  flex:none;
  display:inline-flex; align-items:center; gap:4px;
  font-variant-numeric:tabular-nums;
}
.rs-age svg { width:11px; height:11px; flex:none; display:block; }

.rs-peak {
  grid-column:1 / -1;
  display:flex; align-items:center; gap:5px;
  margin-top:7px; padding-top:6px;
  border-top:1px solid var(--rs-border);
  color:var(--rs-muted);
  font-size:10px; font-weight:700; line-height:12px;
  font-variant-numeric:tabular-nums;
  min-width:0;
}
.rs-peak svg { width:11px; height:11px; flex:none; display:block; }

.rs-peak-lbl {
  flex:1 1 auto; min-width:0;
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
}
.rs-peak-nums { flex:none; display:inline-flex; align-items:center; gap:6px; }
.rs-peak-val { color:var(--rs-text); }
.rs-peak-delta { color:var(--rs-bad); }
.rs-peak.at-peak svg, .rs-peak.at-peak .rs-peak-val { color:var(--rs-good); }
.rs-peak.calibrating svg, .rs-peak.calibrating .rs-peak-val { color:#ffb800; }

.rs-peak.rs-peak-wait { animation:rs-pulse 1.4s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .rs-peak.rs-peak-wait { animation:none; } }
.rs-age.new { color:#ff7a45; }
.rs-age.young { color:#ffb800; }
.rs-age.established { color:var(--rs-muted); }
.rs-grid { grid-area:2 / 3 / 3 / -1; min-width:0; padding-left:10px; justify-content:space-between; gap:0 6px; display:flex; }
.rs-cell { text-align:center; flex-direction:column; align-items:center; gap:2px; min-width:0; display:flex; }

.rs-value { white-space:nowrap; font-size:12px; font-weight:700; line-height:15px; font-variant-numeric:tabular-nums; }
.rs-label { color:var(--rs-muted); white-space:nowrap; font-size:9.5px; font-weight:600; line-height:12px; }
.rs-good { color:var(--rs-good); }
.rs-bad { color:var(--rs-bad); }
.rs-best {
  background:linear-gradient(90deg,#ff7300,#fcd92a);
  -webkit-text-fill-color:transparent; color:#0000;
  -webkit-background-clip:text; background-clip:text;
}

.rs-loading .rs-value { color:#767676; }
.rs-loading .rs-cell { animation:rs-pulse 1.4s ease-in-out infinite; }
@keyframes rs-pulse { 0%,100% { opacity:.55; } 50% { opacity:.85; } }
@media (prefers-reduced-motion: reduce) { .rs-loading .rs-cell { animation:none; } }
`;

const METRIC_LABELS = {
  winrate: "inline.stWinrate",
  kills: "inline.stKills",
  kd: "inline.stKd",
  kr: "inline.stKr",
  adr: "inline.stAdr",
  rws: "inline.stRws",
  rating: "inline.stRating",
} as const;

function registeredOn(activatedAt: string | null | undefined): string {
  if (!activatedAt) return t("age.unknownDate");
  const ms = Date.parse(activatedAt);
  if (Number.isNaN(ms) || ms <= 0) return t("age.unknownDate");
  try {
    return new Date(ms).toLocaleDateString(getLanguage(), {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

function ageMarkupFor(p: InlinePlayer): string {
  const days = p.accountAgeDays;
  if (days === null || days === undefined) return "";
  const label = accountAgeLabel(days);
  const text =
    label.unit === "today"
      ? t("age.today")
      : t(`age.${label.unit}` as "age.day" | "age.month" | "age.year", {
          n: label.value,
        });

  const title = t("age.title", { d: registeredOn(p.activatedAt) });
  return (
    `<span class="rs-age ${accountAgeTier(days)}" title="${escapeAttr(title)}">` +
    `${svgIcon(CALENDAR_PATHS, 11)}<span>${escapeHtml(text)}</span></span>`
  );
}

function formatDrop(drop: number): string {
  return `\u2212${Math.abs(drop)}`;
}

function peakMarkupFor(p: InlinePlayer): string {
  const sp = p.seasonPeak;
  if (!sp) {
    if (!p.seasonPeakPending) return "";
    return (
      `<div class="rs-peak rs-peak-wait">${svgIcon(TREND_DOWN_PATHS, 11)}` +
      `<span class="rs-peak-lbl">${escapeHtml(t("peak.label"))}</span>` +
      `<span class="rs-peak-nums"><span class="rs-peak-val">-</span></span></div>`
    );
  }
  const row = (cls: string, icon: string, label: string, nums: string, title: string): string =>
    `<div class="rs-peak ${cls}" title="${escapeAttr(title)}">${svgIcon(icon, 11)}` +
    `<span class="rs-peak-lbl">${escapeHtml(label)}</span>` +
    `<span class="rs-peak-nums">${nums}</span></div>`;
  if (sp.kind === "calibrating") {
    if (sp.carried === null) {
      return row(
        "calibrating",
        ACTIVITY_PATHS,
        t("peak.calibNoPast"),
        `<span class="rs-peak-val">${sp.played}/${sp.required}</span>`,
        t(sp.carriedUnknown ? "peak.calibTitleUnknown" : "peak.calibTitleBare", {
          played: sp.played,
          required: sp.required,
        }),
      );
    }
    return row(
      "calibrating",
      ACTIVITY_PATHS,
      sp.carriedSeason === null ? t("peak.calibWas") : t("peak.calibWasSeason", { n: sp.carriedSeason }),
      `<span class="rs-peak-val">${sp.carried}</span>`,
      sp.carriedSeason === null
        ? t("peak.calibTitleNoSeason", {
            played: sp.played,
            required: sp.required,
            elo: sp.carried,
          })
        : t("peak.calibTitle", {
            played: sp.played,
            required: sp.required,
            elo: sp.carried,
            n: sp.carriedSeason,
          }),
    );
  }
  if (sp.kind === "atPeak") {
    return row(
      "at-peak",
      TREND_UP_PATHS,
      t("peak.atPeak"),
      `<span class="rs-peak-val">${sp.peak}</span>`,
      t("peak.atPeakTitle", { peak: sp.peak }),
    );
  }
  return row(
    "",
    TREND_DOWN_PATHS,
    t("peak.label"),
    `<span class="rs-peak-val">${sp.peak}</span>` +
      `<span class="rs-peak-delta">${escapeHtml(formatDrop(sp.drop))}</span>`,
    t("peak.dropTitle", {
      peak: sp.peak,
      current: sp.current,
      delta: formatDrop(sp.drop),
    }),
  );
}

interface SteamDetails {
  hours?: number;
  profile?: string;
}

function readSteamDetails(p: InlinePlayer): SteamDetails | undefined {
  const hours =
    typeof p.steamHours === "number" && Number.isFinite(p.steamHours) && p.steamHours >= 0
      ? p.steamHours
      : undefined;

  const profile =
    typeof p.steamId64 === "string" && /^\d{17}$/.test(p.steamId64)
      ? `https://steamcommunity.com/profiles/${p.steamId64}`
      : undefined;
  return hours === undefined && !profile ? undefined : { hours, profile };
}

function updateSteamDetails(
  block: HTMLElement,
  steam: SteamDetails | undefined,
  nickname: string,
): void {
  let details = block.querySelector<HTMLElement>(".rs-steam");
  if (!steam) {
    details?.remove();
    return;
  }
  const language = getLanguage();
  const signature = [language, steam.hours, steam.profile, nickname].join("|");
  if (details?.dataset.signature === signature) return;
  if (!details) {
    details = document.createElement("div");
    details.className = "rs-steam";
    block.append(details);
  }
  details.dataset.signature = signature;

  let total = details.querySelector<HTMLElement>(".rs-steam-hours");
  if (steam.hours === undefined) {
    total?.remove();
  } else {
    if (!total) {
      total = document.createElement("span");
      total.className = "rs-steam-hours";
      details.prepend(total);
    }
    const minutes = steam.hours > 0 && steam.hours < 1;
    total.textContent = new Intl.NumberFormat(language, {
      style: "unit",
      unit: minutes ? "minute" : "hour",
      unitDisplay: "narrow",
      maximumFractionDigits: minutes ? 0 : 1,
    }).format(minutes ? steam.hours * 60 : steam.hours);
    total.title = t("steamHours.value", {
      hours: steam.hours.toLocaleString(language, { maximumFractionDigits: minutes ? 3 : 1 }),
    });
  }
  let link = details.querySelector<HTMLAnchorElement>(".rs-steam-profile");
  if (!steam.profile) {
    link?.remove();
    return;
  }
  if (!link) {
    link = document.createElement("a");
    link.className = "rs-steam-profile";
    link.innerHTML =
      '<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.031 4.524 4.527s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303c0-1.662-1.353-3.015-3.015-3.015-1.665 0-3.015 1.353-3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.663 0 3.015-1.35 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.253 0-2.265-1.014-2.265-2.265z"/></svg>';
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.tabIndex = 0;
    for (const event of ["pointerdown", "mousedown", "click", "auxclick", "keydown", "keyup"]) {
      link.addEventListener(event, (e) => e.stopPropagation());
    }
    details.append(link);
  }
  link.href = steam.profile;
  link.title = t("steamHours.profile", { name: nickname });
  link.setAttribute("aria-label", link.title);
}

function buildStatsBlock(p: InlinePlayer, hasSteam: boolean): HTMLElement | null {
  const s = p.stats;
  const extras = ageMarkupFor(p);
  const fetchedAndEmpty = s === null;
  if (!s && !p.statsPending) {
    if (!hasSteam && (!fetchedAndEmpty || !extras)) return null;
    const bare = document.createElement("div");
    bare.className = "rs rs-bare";
    if (fetchedAndEmpty && extras) {
      bare.innerHTML =
        `<div class="rs-header">` +
        `<span class="rs-caption">${escapeHtml(t("inline.statsNone"))}</span>` +
        extras +
        `</div>`;
    }
    return bare;
  }
  const cell = (value: string, label: string, cls: string): string =>
    `<div class="rs-cell"><span class="rs-value${cls}">${escapeHtml(value)}</span><span class="rs-label">${escapeHtml(label)}</span></div>`;
  const dash = (label: string): string => cell("-", label, "");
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
  const career = s?.scope === "career";
  const grid: string[] = s
    ? [
        metric("winrate", s.winrate, (v) => `${v}%`),
        metric("kills", s.kills, (v) => String(v)),
        metric("kd", s.kd, (v) => v.toFixed(2)),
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
  if (s && !career) {
    grid.push(
      metric("kr", s.kr, (v) => v.toFixed(2)),
      metric("adr", s.adr, (v) => String(v)),
      metric("rws", s.rws, (v) => v.toFixed(1)),
      metric("rating", s.rating, (v) => v.toFixed(2)),
    );
  }
  const sample = s && s.sample > 0 ? s.sample : DEFAULT_STATS_SAMPLE;
  const caption = career ? t("inline.statsCareer") : t("inline.statsCaption", { n: sample });
  const compact = career
    ? ""
    : ` data-short="${escapeAttr(`${sample} ${t("hwm.matchesNoun", { n: sample })}`)}" data-sample="${sample}"`;

  const block = document.createElement("div");
  block.className = s ? "rs" : "rs rs-loading";
  block.setAttribute("title", career ? caption : t("inline.statsTitle", { n: sample }));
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
    `<div class="rs-header">` +
    `<span class="rs-caption"${compact}>${escapeHtml(caption)}</span>` +
    extras +
    `</div>` +
    `<div class="rs-grid">${grid.join("")}</div>` +
    `</div></div>` +
    peakMarkupFor(p);
  return block;
}

function buildMapAction(p: InlinePlayer, onMap: (player: InlinePlayer) => void): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "il";
  wrap.innerHTML =
    `<button class="mapbtn" type="button" aria-label="${escapeAttr(t("inline.mapBtn"))}" title="${escapeAttr(t("inline.mapBtnTitle"))}">` +
    `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">` +
    `<path d="m2 6 7-3 6 3 7-3v15l-7 3-6-3-7 3zM9 3v15m6-12v15"/></svg>` +
    `<span class="label">${escapeHtml(t("inline.mapBtn"))}</span></button>`;
  wrap.querySelector("button")!.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    onMap(p);
  });
  return wrap;
}

const SIG_ATTR = "data-prefire-sig";
const statsOwner = new WeakMap<Element, Pick<InlinePlayer, "player_id" | "nickname">>();

// Popup handlers capture the metrics at creation time. Include those values even if the chip text is unchanged.
function stripSignature(p: InlinePlayer): string {
  const form = p.form;
  if (!form) return "-";
  return [
    form.matches,
    form.daysAgo,
    form.wins,
    form.losses,
    form.capped ? 1 : 0,
    form.verdict ?? "",
    form.kd,
    form.kr,
    form.rating,
    form.winrate,
    form.kdSpread,
    form.krSpread,
  ].join(":");
}

function statsSignature(p: InlinePlayer, hasSteam: boolean): string {
  const metrics = p.stats;
  const stats = metrics
    ? [
        metrics.matchesTotal,
        metrics.sample,
        metrics.winrate,
        metrics.kills,
        metrics.kd,
        metrics.kr,
        metrics.adr,
        metrics.rws,
        metrics.rating,
        metrics.scope,
      ].join("/")
    : p.statsPending
      ? "pending"
      : `${metrics === null ? "empty" : "missing"}/${hasSteam}`;

  const season = p.seasonPeak;
  const peak = !season
    ? p.seasonPeakPending
      ? "pending"
      : "-"
    : season.kind === "calibrating"
      ? `c${season.played}/${season.carried ?? "-"}/${season.carriedUnknown ? "u" : "k"}/${season.carriedSeason ?? "-"}`
      : `${season.kind}${season.peak}/${season.current}`;
  return stats + "|" + (p.accountAgeDays ?? "-") + "|" + peak;
}

let bandPadCache: number | null = null;

function bandPad(host: HTMLElement, body: HTMLElement, nick: HTMLElement | null): number {
  if (bandPadCache !== null) return bandPadCache;
  if (!nick || !body.contains(nick)) return 0;
  let column: HTMLElement = nick;
  while (column.parentElement && column.parentElement !== body) column = column.parentElement;
  if (column.parentElement !== body) return 0;
  const hostBounds = host.getBoundingClientRect();
  const columnBounds = column.getBoundingClientRect();
  if (hostBounds.width <= 0 || columnBounds.width <= 0) return 0;
  bandPadCache = Math.max(0, Math.round(columnBounds.left - hostBounds.left));
  return bandPadCache;
}

const CALIBRATION_ICON = 'svg[data-level="0"][data-calibration="true"]';

function ensureRosterStyle(): void {
  if (document.getElementById(PREVIOUS_ELO_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = PREVIOUS_ELO_STYLE_ID;

  const row = `[class*="ListContentPlayer__Holder"]:has(> [${STRIP_ATTR}])`;
  style.textContent = `
    [${PREVIOUS_ELO_ATTR}] + ${CALIBRATION_ICON} { display:none!important; }
    ${row} [class*="Nickname__Container"] { flex-wrap:wrap; row-gap:3px; }
    ${row} [class*="Nickname__Name"] { flex-shrink:0; max-width:100%; }
    ${row} [class*="ListContentPlayer__Body"] { flex-wrap:wrap; row-gap:4px; }
    ${row} [class*="ListContentPlayer__MiddleSlotWrapper"] { min-width:105px; }
    ${row} [class*="ListContentPlayer__SlotWrapper"]:last-child { margin-left:auto; }
  `;
  (document.head ?? document.documentElement).appendChild(style);
}

const PREVIOUS_RATING_CSS = `
${LEVEL_RING_CSS}
:host { display:inline-flex; flex:none; align-items:center; white-space:nowrap; gap:5px; }
.was { font:500 11px/20px ${FONT_SANS}; color:#a7a7a7; }
.elo { font:500 14px/20px ${FONT_SANS}; color:#ccc; font-variant-numeric:tabular-nums; }
.lvl-ring.lvl-ring--m { --lvl-c:#a7a7a7; width:32px; height:32px; }
.lvl-ring--m svg { width:100%; height:100%; }
.lvl-ring--m .lvl-ring__n { font:700 13px/1 ${FONT_SANS}; color:#ccc; }
`;

function syncPreviousElo(row: HTMLElement, player: InlinePlayer, cfg: RoomInlineConfig): InlinePlayer {
  const existing = row.querySelector<HTMLElement>(`[${PREVIOUS_ELO_ATTR}]`);
  const lookup = cfg.previousRating;
  const icon = lookup && row.querySelector<SVGElement>(CALIBRATION_ICON);
  const slot = icon?.parentElement;
  if (!lookup || !icon || !slot || slot.querySelector('[title="Elo" i]')) {
    existing?.remove();
    return player;
  }
  const peak = player.seasonPeak;
  const previous = lookup(player.player_id);
  const elo = previous?.elo ?? (peak?.kind === "calibrating" ? peak.carried : null);
  if (elo == null || !Number.isSafeInteger(elo) || elo <= 0) {
    existing?.remove();
    return player;
  }
  const level = previous?.level ?? levelForElo(elo);
  const description = t("peak.previousLevelTitle", { elo, level });
  if (
    existing?.nextElementSibling !== icon ||
    existing.shadowRoot?.querySelector<HTMLElement>(".lvl-ring")?.title !== description
  ) {
    existing?.remove();

    const host = document.createElement("span");
    host.setAttribute(PREVIOUS_ELO_ATTR, "");
    host.title = t("peak.previousTitle", { elo });

    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML =
      `<style>${PREVIOUS_RATING_CSS}</style>` +
      `<span class="was">${escapeHtml(t("peak.previousLabel"))}</span>` +
      `<span class="elo">${elo}</span>` +
      levelRingHtml(level);

    const ring = shadow.querySelector<HTMLElement>(".lvl-ring")!;
    ring.title = description;
    ring.setAttribute("aria-label", description);
    slot.insertBefore(host, icon);
  }
  return peak?.kind === "calibrating" || player.seasonPeakPending
    ? { ...player, seasonPeak: null, seasonPeakPending: false }
    : player;
}

export function mountRoomInline(players: InlinePlayer[], cfg: RoomInlineConfig): number {
  bandPadCache = null;

  let injected = 0;
  for (const player of players) {
    const row = cfg.getRow(player);
    if (!row) continue;
    ensureRosterStyle();

    const p = syncPreviousElo(row, player, cfg);
    const steam = readSteamDetails(p);
    const statsSig = statsSignature(p, !!steam);
    const mountStats = (): void => {
      const existing = row.querySelector(`[${STATS_ATTR}]`);
      // A roster row can be reused for another player without being removed from the page.
      const owner = existing && statsOwner.get(existing);
      const sameOwner = owner?.player_id === p.player_id && owner.nickname === p.nickname;
      const current = sameOwner ? existing?.shadowRoot?.querySelector<HTMLElement>(".rs") : null;
      if (existing && current && existing.getAttribute(SIG_ATTR) === statsSig) {
        updateSteamDetails(current, steam, p.nickname);
        return;
      }
      const statsBlock = buildStatsBlock(p, !!steam);
      if (existing && current && statsBlock) {
        current.className = statsBlock.className;
        current.title = statsBlock.title;
        // Preserve the Steam link and its focus while the other metrics update.
        for (const child of Array.from(current.children)) {
          if (!child.classList.contains("rs-steam")) child.remove();
        }
        current.prepend(...Array.from(statsBlock.children));
        existing.setAttribute(SIG_ATTR, statsSig);
        existing.toggleAttribute("data-stats-ready", !!p.stats);
        updateSteamDetails(current, steam, p.nickname);
        return;
      }
      existing?.remove();
      if (!statsBlock) return;
      updateSteamDetails(statsBlock, steam, p.nickname);

      const statsHost = document.createElement("div");
      statsOwner.set(statsHost, { player_id: p.player_id, nickname: p.nickname });
      statsHost.setAttribute(STATS_ATTR, "1");
      statsHost.toggleAttribute("data-stats-ready", !!p.stats);
      statsHost.setAttribute(SIG_ATTR, statsSig);
      statsHost.style.display = "block";
      statsHost.style.width = "100%";

      const statsShadow = statsHost.attachShadow({ mode: "open" });
      const statsStyle = document.createElement("style");
      statsStyle.textContent = STATS_CSS;
      statsShadow.append(statsStyle, statsBlock);
      row.appendChild(statsHost);
    };

    const stripSig = [p.player_id, p.nickname, !!cfg.onMap, stripSignature(p)].join(":");
    const existingStrip = row.querySelector(`[${STRIP_ATTR}]`);
    if (existingStrip) {
      if (existingStrip.getAttribute(SIG_ATTR) === stripSig) {
        mountStats();
        continue;
      }
      existingStrip.remove();
    }
    const host = document.createElement("span");
    host.setAttribute(STRIP_ATTR, "1");
    host.setAttribute(SIG_ATTR, stripSig);

    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CSS;
    shadow.appendChild(style);

    const rowEl = document.createElement("div");
    rowEl.className = "ilrow";

    const formChip = buildFormChip(p.form, p.nickname);
    host.toggleAttribute("data-has-form", !!formChip);
    if (formChip) rowEl.appendChild(formChip);
    if (cfg.onMap) rowEl.appendChild(buildMapAction(p, cfg.onMap));
    shadow.appendChild(rowEl);

    const anchor = cfg.getAnchor?.(p, row) ?? null;
    const body = row.querySelector<HTMLElement>('[class*="ListContentPlayer__Body"]');
    if (body && body.parentElement && row.contains(body)) {
      host.style.display = "block";
      host.style.width = "100%";
      host.style.margin = "6px 0 2px";
      host.style.position = "relative";
      host.style.zIndex = "5";
      host.style.order = "-1";
      body.after(host);

      const pad = bandPad(host, body, anchor);
      if (pad > 0) host.style.setProperty("--pf-avatar-pad", `${pad}px`);
    } else if (anchor && row.contains(anchor) && anchor.parentElement) {
      host.style.display = "inline-flex";
      host.style.verticalAlign = "middle";
      anchor.parentElement.insertBefore(host, anchor.nextSibling);
    } else {
      host.style.display = "inline-flex";
      host.style.verticalAlign = "middle";
      row.appendChild(host);
    }
    mountStats();
    syncFormPopover(existingStrip, formChip, p.nickname, p.form);
    injected++;
  }
  return injected;
}

export function clearRoomInline(): void {
  document.getElementById(PREVIOUS_ELO_STYLE_ID)?.remove();
  clearFormUi();
  document.querySelectorAll(`[${STRIP_ATTR}]`).forEach((e) => e.remove());
  document.querySelectorAll(`[${STATS_ATTR}]`).forEach((e) => e.remove());
  document.querySelectorAll(`[${PREVIOUS_ELO_ATTR}]`).forEach((e) => e.remove());
}

/**
 * Map predictor: an estimate of each team's advantage per map. During the veto,
 * every map card gets an overlay reading "team 1 win rate · swords · team 2 win
 * rate", with the number of matches behind each percentage.
 *
 * The figure is a POOLED win rate, not a mean of means: every match of each of
 * the five players counts as one sample on its own map, over their recent 5v5
 * matches. There are no weights and no thresholds; zero matches played renders
 * as a dash.
 *
 * The SOURCE is match-rounds, the same data that feeds the stats row in the
 * strip, and it is requested THROUGH THE SAME cache: in a room with the stats
 * row enabled, the predictor costs no extra requests at all. The alternative
 * source would be the stats/time family, but that one also powers FACEIT's own
 * page widgets, and a burst of ten requests there would eat into the user's own
 * session budget (see room-inline-layer.ts). Requests go out in batches and
 * pause while the family is in cooldown.
 *
 * Rendering: an absolutely positioned overlay at the right edge of the map
 * card, reserving the width of the pick buttons on the right. Data is fetched
 * once per room through the API client (cache, semaphore, cooldowns), and the
 * overlays survive re-renders through the apply observer, like every other
 * injected node.
 */

import { t } from "../../shared/i18n";
import { escapeHtml } from "../../shared/sanitize";
import { normalizePickerMapKey } from "../../shared/picker-maps";
import { MAP_PREDICT_ATTR } from "../shared/injected-attrs";
import {
  fetchMatchRounds,
  fetchMatchV2Info,
  isRateLimited,
  type MatchRound,
} from "./faceit-internal-api";

export { MAP_PREDICT_ATTR };

const CARD_SELECTOR = '[class*="styles__HolderDiv"]';
const MAP_NAME_SELECTOR = '[class*="styles__Name"]';
/** The pick/ban button container at the right edge of the card. */
const END_SLOT_SELECTOR = '[class*="EndSlot"]';

const SCAN_INTERVAL_MS = 3000;
const ROUNDS_LIMIT = 30;
/** Gap between the overlay and the pick buttons. */
const EDGE_PAD_PX = 16;
/** Roster requests go out in batches, as in room-inline-layer: a burst of ten
 *  flirts with the session limit shared with the user's own pages. */
const CHUNK_SIZE = 4;
const CHUNK_GAP_MS = 350;
/** Backoff delays before retrying a failed load. A FINITE list, like
 *  SCOUT_RETRY_DELAYS_MS in the layer. Retrying forever on a persistent error
 *  such as a 403 or 404 would hammer out twelve requests a minute for as long
 *  as the room stayed open. */
const LOAD_RETRY_DELAYS_MS = [5000, 20000, 60000];

export interface MapPrediction {
  wr1: number | null;
  wr2: number | null;
  /** The team's average kills on the map (pooled, like the win rate). */
  kills1: number | null;
  kills2: number | null;
  samples1: number;
  samples2: number;
}

interface MapTally {
  wins: number;
  played: number;
  kills: number;
  killMatches: number;
}

/** Pooled win rate and average kills for both teams on every map in the pool:
 *  each match of each player counts as one sample on its own map. */
export function computeMapPredictions(
  team1: Array<MatchRound[] | null>,
  team2: Array<MatchRound[] | null>,
  mapClasses: string[],
): Record<string, MapPrediction> {
  const tally = (team: Array<MatchRound[] | null>): Record<string, MapTally> => {
    const acc: Record<string, MapTally> = {};
    for (const cls of mapClasses) acc[cls] = { wins: 0, played: 0, kills: 0, killMatches: 0 };
    for (const matches of team) {
      for (const m of matches ?? []) {
        if (!m.map) continue;
        const slot = acc[m.map];
        if (!slot) continue;
        // Kills are counted for matches with an unknown outcome too: they are
        // independent metrics, and there is no reason to shrink the kills
        // sample because a win flag is missing.
        if (m.kills !== null) {
          slot.kills += m.kills;
          slot.killMatches += 1;
        }
        if (m.win === null) continue;
        slot.played += 1;
        if (m.win) slot.wins += 1;
      }
    }
    return acc;
  };
  const t1 = tally(team1);
  const t2 = tally(team2);
  const wr = (s: MapTally): number | null =>
    s.played > 0 ? (s.wins / s.played) * 100 : null;
  const avgKills = (s: MapTally): number | null =>
    s.killMatches > 0 ? s.kills / s.killMatches : null;
  const out: Record<string, MapPrediction> = {};
  for (const cls of mapClasses) {
    out[cls] = {
      wr1: wr(t1[cls]),
      wr2: wr(t2[cls]),
      kills1: avgKills(t1[cls]),
      kills2: avgKills(t2[cls]),
      samples1: t1[cls].played,
      samples2: t2[cls].played,
    };
  }
  return out;
}

// lucide `swords`, used as the separator between the two percentages.
const SWORDS_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"' +
  ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/><line x1="13" x2="19" y1="19" y2="13"/>' +
  '<line x1="16" x2="20" y1="16" y2="20"/><line x1="19" x2="21" y1="21" y2="19"/>' +
  '<polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5"/><line x1="5" x2="9" y1="14" y2="18"/>' +
  '<line x1="7" x2="4" y1="17" y2="20"/><line x1="3" x2="5" y1="19" y2="21"/></svg>';

// Overlay CSS. The font is Play, matching the rest of the room UI.
const CSS = `
:host { all: initial; }
.mp {
  pointer-events:none; -webkit-user-select:none; user-select:none;
  text-transform:uppercase; align-items:center; gap:6px;
  font-weight:700; display:inline-flex;
  font-family:'Play',system-ui,sans-serif;
  font-variant-numeric:tabular-nums; -webkit-font-smoothing:antialiased;
  color:#c2c2ca;
}
/* Each metric is its own column with a caption under the number: the win rate
 * (and how many matches it is based on) and the average kills. A caption is
 * more honest than an icon here: "16.5" next to "32%" would otherwise read as a
 * second percentage. */
.mp-cell { display:inline-flex; align-items:flex-start; gap:9px; flex:none; }
.mp-metric { display:inline-flex; flex-direction:column; align-items:center; gap:1px; }
.mp-wr { font-size:12px; }
.mp-kills { font-size:12px; }
.mp-cap {
  color:#8f8f98; font-size:8px; font-weight:400; letter-spacing:.02em;
  white-space:nowrap;
}
.mp-vs { flex:none; justify-content:center; align-items:center; display:flex; color:#c2c2ca; }
.mp-loading { text-align:center; color:#a0a0a8; letter-spacing:1px; flex:auto; font-weight:500; }
.wr-good { color:#62c16e; }
.wr-bad { color:#ff6c6c; }
.wr-even { color:#c2c2ca; }
`;

function wrText(v: number | null): string {
  return v === null ? "—" : `${Math.round(v)}%`;
}

/** Coloured by the ROUNDED values, the ones the user actually sees: 33.3% and
 *  33.0% both render as "33%", so colouring one good and the other bad would
 *  read as a bug. */
function wrClass(mine: number | null, other: number | null): string {
  if (mine === null || other === null) return "wr-even";
  const a = Math.round(mine);
  const b = Math.round(other);
  if (a === b) return "wr-even";
  return a > b ? "wr-good" : "wr-bad";
}

function killsText(v: number | null): string {
  return v === null ? "—" : v.toFixed(1);
}

/** Kills are coloured by the same ROUNDED values the user sees, so 16.64 and
 *  16.6 render identically and both stay neutral. */
function killsClass(mine: number | null, other: number | null): string {
  if (mine === null || other === null) return "wr-even";
  const a = Math.round(mine * 10);
  const b = Math.round(other * 10);
  if (a === b) return "wr-even";
  return a > b ? "wr-good" : "wr-bad";
}

interface CellSide {
  wr: number | null;
  kills: number | null;
  samples: number;
}

function cellHtml(mine: CellSide, other: CellSide): string {
  return (
    `<span class="mp-cell">` +
    `<span class="mp-metric">` +
    `<span class="mp-wr ${wrClass(mine.wr, other.wr)}">${wrText(mine.wr)}</span>` +
    `<span class="mp-cap">${escapeHtml(t("predict.samples", { n: mine.samples }))}</span>` +
    `</span>` +
    `<span class="mp-metric">` +
    `<span class="mp-kills ${killsClass(mine.kills, other.kills)}">${escapeHtml(killsText(mine.kills))}</span>` +
    `<span class="mp-cap">${escapeHtml(t("predict.killsCaption"))}</span>` +
    `</span></span>`
  );
}

export interface MapPredictorHandle {
  destroy(): void;
}

/** Veto cards whose map name was recognised, in any data state. */
function vetoCards(root: ParentNode): Array<{ card: HTMLElement; name: string }> {
  const out: Array<{ card: HTMLElement; name: string }> = [];
  for (const card of Array.from(root.querySelectorAll<HTMLElement>(CARD_SELECTOR))) {
    const name = card.querySelector(MAP_NAME_SELECTOR)?.textContent?.trim();
    if (name) out.push({ card, name });
  }
  return out;
}

export function mountMapPredictor(matchId: string): MapPredictorHandle {
  let destroyed = false;
  let rafHandle: number | null = null;
  let predictions: Record<string, MapPrediction> | null = null;
  /** name.toLowerCase() → className, from the room's map pool. */
  let nameToClass: Record<string, string> = {};
  let loadState: "loading" | "ready" | "error" = "loading";
  let loadStarted = false;

  /** Roster rounds in batches of CHUNK_SIZE. The cache is shared with the
   *  stats row, so if that has already fetched a player there is no request
   *  here at all. */
  const loadRounds = async (ids: string[]): Promise<Array<MatchRound[] | null>> => {
    const out: Array<MatchRound[] | null> = [];
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      if (destroyed) return out;
      const chunk = ids.slice(i, i + CHUNK_SIZE);
      const got = await Promise.all(chunk.map((id) => fetchMatchRounds(id, ROUNDS_LIMIT)));
      out.push(...got);
      // While in cooldown the responses come back as an immediate null, so
      // pausing is pointless and the retry loop will handle it. Otherwise keep
      // the same rhythm as the layer.
      if (i + CHUNK_SIZE < ids.length && !isRateLimited("match-rounds")) {
        await new Promise((r) => setTimeout(r, CHUNK_GAP_MS));
      }
    }
    return out;
  };

  let retryAttempt = 0;
  const startLoad = (): void => {
    if (loadStarted || destroyed) return;
    loadStarted = true;
    void (async () => {
      /** Whether another attempt is worthwhile: empty data can have a temporary
       *  cause (the family is in cooldown) or a final one (a match with no map
       *  pool). */
      let retryable = false;
      try {
        const info = await fetchMatchV2Info(matchId);
        if (destroyed) return;
        const pool = info?.mapPool ?? [];
        const f1 = info?.factions.faction1 ?? [];
        const f2 = info?.factions.faction2 ?? [];
        if (!info) {
          // No network, a 429, or a failure: no data now, but the match may
          // answer later.
          loadState = "error";
          retryable = true;
        } else if (pool.length === 0 || f1.length === 0 || f2.length === 0) {
          // The match answered and simply has no map pool, so there is nothing
          // to retry.
          loadState = "error";
        } else {
          nameToClass = Object.fromEntries(
            pool.map((m) => [m.name.toLowerCase(), m.className]),
          );
          const s1 = await loadRounds(f1);
          const s2 = destroyed ? [] : await loadRounds(f2);
          if (destroyed) return;
          const all = [...s1, ...s2];
          if (all.every((r) => r === null || r.length === 0)) {
            // Not a single response: the family is in cooldown, data will come.
            // An empty list counts as "no answer" too. FACEIT's own statistics
            // service returns 200 with empty match rounds when it fails, and a
            // prediction computed from that drew "0 matches" for both sides
            // instead of asking again.
            loadState = "error";
            retryable = true;
          } else {
            predictions = computeMapPredictions(s1, s2, pool.map((m) => m.className));
            loadState = "ready";
          }
        }
      } catch {
        loadState = "error";
        retryable = true;
      }
      // Retry only on recoverable failures, and only a FINITE number of times.
      // On a persistent error an unbounded loop would hammer out twelve
      // requests a minute for the whole life of the room.
      const delay = LOAD_RETRY_DELAYS_MS[retryAttempt];
      if (loadState === "error" && retryable && !destroyed && delay !== undefined) {
        retryAttempt++;
        window.setTimeout(() => {
          // The veto is already over, so there is nowhere for the overlay to
          // appear and no reason to retry.
          if (destroyed || vetoCards(document).length === 0) return;
          loadStarted = false;
          loadState = "loading";
          startLoad();
        }, delay);
      }
      schedule();
    })();
  };

  const overlayHtml = (name: string): string => {
    if (loadState === "loading") return `<span class="mp-loading">···</span>`;
    const cls = nameToClass[name.toLowerCase()];
    const p = cls ? predictions?.[cls] : undefined;
    if (loadState === "error" || !p) return `<span class="mp-loading">—</span>`;
    const side1 = { wr: p.wr1, kills: p.kills1, samples: p.samples1 };
    const side2 = { wr: p.wr2, kills: p.kills2, samples: p.samples2 };
    return (
      cellHtml(side1, side2) +
      `<span class="mp-vs">${SWORDS_SVG}</span>` +
      cellHtml(side2, side1)
    );
  };

  /** Whether a card LOOKS like a map rather than a server or region entry in
   *  the same container: strictly against the room's pool once it has loaded,
   *  and against the local map list before that, so the placeholder does not
   *  flicker on a server card. */
  const isMapCard = (name: string): boolean =>
    loadState === "ready" || loadState === "error"
      ? nameToClass[name.toLowerCase()] !== undefined
      : normalizePickerMapKey(name) !== null;

  const apply = (): void => {
    if (destroyed) return;
    const all = vetoCards(document);
    if (all.length === 0) return;
    const cards = all.filter(({ card, name }) => {
      if (isMapCard(name)) return true;
      // Not a map, or dropped out of the pool after loading: remove the overlay.
      card.querySelector(`[${MAP_PREDICT_ATTR}]`)?.remove();
      return false;
    });
    if (cards.length === 0) return;
    startLoad();
    for (const { card, name } of cards) {
      // Do not overlap the pick buttons: reserve their width plus a gap on the
      // right. That width is PART of the idempotency key, because the BAN and
      // PICK buttons change every veto round and the overlay has to move with
      // them.
      const endSlot = card.querySelector<HTMLElement>(END_SLOT_SELECTOR);
      const rightPad = Math.round(
        (endSlot?.getBoundingClientRect().width ?? 0) + EDGE_PAD_PX,
      );
      const state = `${loadState}:${rightPad}:${name.toLowerCase()}`;
      const existing = card.querySelector<HTMLElement>(`[${MAP_PREDICT_ATTR}]`);
      if (existing?.getAttribute(MAP_PREDICT_ATTR) === state) continue;
      existing?.remove();

      const pos = getComputedStyle(card).position;
      if (pos === "static" || pos === "") card.style.position = "relative";

      const host = document.createElement("span");
      host.setAttribute(MAP_PREDICT_ATTR, state);
      host.style.position = "absolute";
      host.style.top = "0";
      host.style.bottom = "0";
      host.style.right = "0";
      host.style.display = "flex";
      host.style.alignItems = "center";
      host.style.paddingRight = `${rightPad}px`;
      host.style.pointerEvents = "none";
      host.style.zIndex = "5";
      const shadow = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = CSS;
      const wrap = document.createElement("span");
      wrap.className = "mp";
      // No title attribute here: the overlay is pointer-events:none, so a
      // native tooltip on it would never open.
      wrap.innerHTML = overlayHtml(name);
      shadow.append(style, wrap);
      card.appendChild(host);
    }
  };

  const schedule = (): void => {
    if (destroyed || rafHandle !== null) return;
    rafHandle = window.requestAnimationFrame(() => {
      rafHandle = null;
      apply();
    });
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.body ?? document.documentElement, {
    childList: true,
    subtree: true,
  });
  const intervalId = window.setInterval(apply, SCAN_INTERVAL_MS);
  apply();

  return {
    destroy(): void {
      destroyed = true;
      observer.disconnect();
      window.clearInterval(intervalId);
      if (rafHandle !== null) window.cancelAnimationFrame(rafHandle);
      document.querySelectorAll(`[${MAP_PREDICT_ATTR}]`).forEach((e) => e.remove());
    },
  };
}

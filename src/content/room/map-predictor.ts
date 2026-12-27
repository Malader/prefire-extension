import { t } from "../../shared/i18n";
import { escapeHtml } from "../../shared/sanitize";
import { normalizePickerMapKey } from "../../shared/picker-maps";
import { MAP_PREDICT_ATTR } from "../shared/injected-attrs";
import { fetchMatchV2Info, fetchPlayerTimeStats } from "./faceit-internal-api";
import { FONT_SANS } from "../../shared/fonts";

export { MAP_PREDICT_ATTR };
const CARD_SELECTOR = '[class*="styles__HolderDiv"]';
const MAP_NAME_SELECTOR = '[class*="styles__Name"]';
const END_SLOT_SELECTOR = [
  '[class*="EndSlot"]',
  '[class*="endSlot"]',
  "button",
  '[role="button"]',
  "a[href]",
  '[class*="Button"]',
].join(", ");

const SCAN_INTERVAL_MS = 3000;
const ROUNDS_LIMIT = 30;
const EDGE_PAD_PX = 16;
const LOAD_RETRY_DELAYS_MS = [5000, 20000, 60000];

export interface MapPrediction {
  wr1: number | null;
  wr2: number | null;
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

export interface MapSample {
  map: string | null;
  win: boolean | null;
  kills: number | null;
}

export function computeMapPredictions(
  team1: Array<MapSample[] | null>,
  team2: Array<MapSample[] | null>,
  mapClasses: string[],
): Record<string, MapPrediction> {
  const tally = (team: Array<MapSample[] | null>): Record<string, MapTally> => {
    const byMap: Record<string, MapTally> = {};
    for (const mapClass of mapClasses)
      byMap[mapClass] = { wins: 0, played: 0, kills: 0, killMatches: 0 };
    for (const matches of team) {
      for (const match of matches ?? []) {
        if (!match.map) continue;
        const mapTally = byMap[match.map];
        if (!mapTally) continue;
        // Kill counts and outcomes can be missing independently. Each metric has its own denominator.
        if (match.kills !== null) {
          mapTally.kills += match.kills;
          mapTally.killMatches += 1;
        }
        if (match.win === null) continue;
        mapTally.played += 1;
        if (match.win) mapTally.wins += 1;
      }
    }
    return byMap;
  };

  const firstTeam = tally(team1);
  const secondTeam = tally(team2);
  const winRate = (s: MapTally): number | null => (s.played > 0 ? (s.wins / s.played) * 100 : null);
  const averageKills = (s: MapTally): number | null =>
    s.killMatches > 0 ? s.kills / s.killMatches : null;
  const out: Record<string, MapPrediction> = {};
  for (const mapClass of mapClasses) {
    out[mapClass] = {
      wr1: winRate(firstTeam[mapClass]),
      wr2: winRate(secondTeam[mapClass]),
      kills1: averageKills(firstTeam[mapClass]),
      kills2: averageKills(secondTeam[mapClass]),
      samples1: firstTeam[mapClass].played,
      samples2: secondTeam[mapClass].played,
    };
  }
  return out;
}

const SWORDS_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"' +
  ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/><line x1="13" x2="19" y1="19" y2="13"/>' +
  '<line x1="16" x2="20" y1="16" y2="20"/><line x1="19" x2="21" y1="21" y2="19"/>' +
  '<polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5"/><line x1="5" x2="9" y1="14" y2="18"/>' +
  '<line x1="7" x2="4" y1="17" y2="20"/><line x1="3" x2="5" y1="19" y2="21"/></svg>';

const CSS = `
:host { all: initial; }
.mp {
  pointer-events:none; -webkit-user-select:none; user-select:none;
  text-transform:uppercase; align-items:center; gap:6px;
  font-weight:700; display:inline-flex;
  font-family:${FONT_SANS};
  font-variant-numeric:tabular-nums; -webkit-font-smoothing:antialiased;
  color:#ccc;
}

.mp-cell { display:inline-flex; align-items:flex-start; gap:9px; flex:none; }
.mp-metric { display:inline-flex; flex-direction:column; align-items:center; gap:1px; }
.mp-wr { font-size:12px; }
.mp-kills { font-size:12px; }
.mp-cap {
  color:#a7a7a7; font-size:9px; font-weight:600; letter-spacing:.02em;
  white-space:nowrap;
}
.mp-vs { flex:none; justify-content:center; align-items:center; display:flex; color:#ccc; }
.mp-loading { text-align:center; color:#a7a7a7; letter-spacing:1px; flex:auto; font-weight:500; }
.wr-good { color:#62c16e; }
.wr-bad { color:#ff6c6c; }
.wr-even { color:#ccc; }

.mp.compact { gap:4px; }
.mp.compact .mp-cell { gap:6px; }
.mp.compact .mp-cap { display:none; }
`;

function wrText(v: number | null): string {
  return v === null ? "—" : `${Math.round(v)}%`;
}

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

export function reservedRightPx(card: HTMLElement): number {
  const cardRect = card.getBoundingClientRect();
  if (cardRect.width <= 0) return EDGE_PAD_PX;
  const middle = cardRect.left + cardRect.width / 2;
  let leftmost = cardRect.right;
  const tile = card.closest('[data-testid="matchPreference"]') ?? card;
  for (const el of Array.from(tile.querySelectorAll<HTMLElement>(END_SLOT_SELECTOR))) {
    if (el.closest(`[${MAP_PREDICT_ATTR}]`)) continue;
    const r = el.getBoundingClientRect();
    if (r.left < middle) continue;
    leftmost = Math.min(leftmost, r.left);
  }
  return Math.round(cardRect.right - leftmost) + EDGE_PAD_PX;
}

function place(host: HTMLElement, card: HTMLElement, rightPad: number): void {
  host.hidden = false;
  host.style.right = `${rightPad}px`;

  const cardRect = card.getBoundingClientRect();
  const wrap = host.shadowRoot?.querySelector<HTMLElement>(".mp") ?? null;
  if (!wrap || cardRect.width <= 0) {
    host.style.display = "flex";
    return;
  }
  const nameEl = card.querySelector<HTMLElement>(MAP_NAME_SELECTOR);
  const nameRight = nameEl?.getBoundingClientRect().right ?? cardRect.left;
  const budget = cardRect.right - rightPad - nameRight - 6;
  const fits = (): boolean => {
    const w = wrap.getBoundingClientRect().width;
    return w <= 0 || w <= budget;
  };
  host.style.display = "flex";
  // Measure full labels first on every pass so they can return when the card widens.
  wrap.classList.remove("compact");
  if (fits()) return;
  wrap.classList.add("compact");
  if (fits()) return;
  host.style.display = "none";
  host.hidden = true;
}

export interface MapPredictorHandle {
  destroy(): void;
}

interface VetoCard {
  card: HTMLElement;
  name: string;
}

function vetoCards(root: ParentNode): VetoCard[] {
  const out: VetoCard[] = [];
  for (const card of Array.from(root.querySelectorAll<HTMLElement>(CARD_SELECTOR))) {
    const name = card.querySelector(MAP_NAME_SELECTOR)?.textContent?.trim();
    if (name) out.push({ card, name });
  }
  return out;
}

export function mountMapPredictor(
  matchId: string,
  preferSeasonWindow: () => boolean = () => false,
): MapPredictorHandle {
  let destroyed = false;
  let rafHandle: number | null = null;
  let predictions: Record<string, MapPrediction> | null = null;
  let nameToClass: Record<string, string> = {};
  let loadState: "loading" | "ready" | "error" = "loading";
  let loadStarted = false;
  const loadSamples = async (ids: string[]): Promise<Array<MapSample[] | null>> => {
    if (destroyed) return [];
    const withPeak = preferSeasonWindow();
    return Promise.all(ids.map((id) => fetchPlayerTimeStats(id, ROUNDS_LIMIT, withPeak)));
  };

  let retryAttempt = 0;
  const startLoad = (): void => {
    if (loadStarted || destroyed) return;
    loadStarted = true;
    void (async () => {
      let retryable = false;
      try {
        const info = await fetchMatchV2Info(matchId);
        if (destroyed) return;
        const pool = info?.mapPool ?? [];
        const firstTeamIds = info?.factions.faction1 ?? [];
        const secondTeamIds = info?.factions.faction2 ?? [];
        if (!info) {
          loadState = "error";
          retryable = true;
        } else if (pool.length === 0 || firstTeamIds.length === 0 || secondTeamIds.length === 0) {
          loadState = "error";
        } else {
          nameToClass = Object.fromEntries(pool.map((m) => [m.name.toLowerCase(), m.className]));

          const samples = await loadSamples([...firstTeamIds, ...secondTeamIds]);
          if (destroyed) return;
          const firstTeamSamples = samples.slice(0, firstTeamIds.length);
          const secondTeamSamples = samples.slice(firstTeamIds.length);
          const hasNoSamples = (team: Array<MapSample[] | null>): boolean =>
            team.every((r) => r === null || r.length === 0);
          // Avoid comparing a populated team against an empty sample as if its win rate were zero.
          if (hasNoSamples(firstTeamSamples) || hasNoSamples(secondTeamSamples)) {
            loadState = "error";
            retryable = true;
          } else {
            predictions = computeMapPredictions(
              firstTeamSamples,
              secondTeamSamples,
              pool.map((m) => m.className),
            );
            loadState = "ready";
          }
        }
      } catch {
        loadState = "error";
        retryable = true;
      }
      const delay = LOAD_RETRY_DELAYS_MS[retryAttempt];
      if (loadState === "error" && retryable && !destroyed && delay !== undefined) {
        retryAttempt++;
        window.setTimeout(() => {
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
    const mapClass = nameToClass[name.toLowerCase()];
    const prediction = mapClass ? predictions?.[mapClass] : undefined;
    if (loadState === "error" || !prediction) return `<span class="mp-loading">—</span>`;
    const side1 = { wr: prediction.wr1, kills: prediction.kills1, samples: prediction.samples1 };
    const side2 = { wr: prediction.wr2, kills: prediction.kills2, samples: prediction.samples2 };
    return cellHtml(side1, side2) + `<span class="mp-vs">${SWORDS_SVG}</span>` + cellHtml(side2, side1);
  };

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
      card.querySelector(`[${MAP_PREDICT_ATTR}]`)?.remove();
      return false;
    });
    if (cards.length === 0) return;
    startLoad();
    for (const { card, name } of cards) {
      const rightPad = reservedRightPx(card);
      const state = `${loadState}:${name.toLowerCase()}`;
      const existing = card.querySelector<HTMLElement>(`[${MAP_PREDICT_ATTR}]`);
      if (existing?.getAttribute(MAP_PREDICT_ATTR) === state) {
        place(existing, card, rightPad);
        continue;
      }
      existing?.remove();

      const pos = getComputedStyle(card).position;
      if (pos === "static" || pos === "") card.style.position = "relative";
      const host = document.createElement("span");
      host.setAttribute(MAP_PREDICT_ATTR, state);
      host.style.position = "absolute";
      host.style.top = "0";
      host.style.bottom = "0";
      host.style.display = "flex";
      host.style.alignItems = "center";
      host.style.pointerEvents = "none";
      host.style.zIndex = "5";

      const shadow = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = CSS;

      const wrap = document.createElement("span");
      wrap.className = "mp";
      wrap.innerHTML = overlayHtml(name);
      shadow.append(style, wrap);
      card.appendChild(host);
      place(host, card, rightPad);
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
  window.addEventListener("resize", schedule);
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
      window.removeEventListener("resize", schedule);
      window.clearInterval(intervalId);
      if (rafHandle !== null) window.cancelAnimationFrame(rafHandle);
      document.querySelectorAll(`[${MAP_PREDICT_ATTR}]`).forEach((e) => e.remove());
    },
  };
}

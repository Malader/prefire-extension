/**
 * "Have we met?", a pure histogram over the VIEWER'S own match history
 * (fetchSelfMatchHistory): one request answers the question for the whole
 * lobby. No DOM and no network here, so it is unit-tested directly.
 *
 * Together vs versus: the viewer's faction in a past match contains their id, so
 * everyone in that faction was a teammate and the other faction were opponents.
 * Win/loss comes from the payload's `winner` normalised against faction ids; an
 * unfinished or unknown winner leaves the result undefined and is drawn as a
 * dash. The room's current match is NOT excluded, it is shown as a "now" row.
 */

import type { HistoryMatch } from "./faceit-internal-api";
import type { HwmMatchRef, HwmSummary } from "./have-we-met-ui";

export interface HwmHistogramEntry {
  withCount: number;
  againstCount: number;
  matches: HwmMatchRef[];
}

/** Accepts ISO strings and epoch numbers (seconds or ms), the history
 *  payload is inconsistent across matches. NaN-safe: unparsable → 0. */
export function parseEndTime(raw: string): number {
  if (!raw) return 0;
  const asNumber = Number(raw);
  if (Number.isFinite(asNumber) && asNumber > 0) {
    return asNumber < 1e12 ? asNumber * 1000 : asNumber;
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeWinner(
  winner: string,
  teams: NonNullable<HistoryMatch["teams"]>,
): "faction1" | "faction2" | null {
  if (winner === "faction1" || (teams.faction1.id && winner === teams.faction1.id)) {
    return "faction1";
  }
  if (winner === "faction2" || (teams.faction2.id && winner === teams.faction2.id)) {
    return "faction2";
  }
  return null;
}

/**
 * Build the per-opponent histogram from the viewer's history. `maps` (matchId →
 * raw map id, e.g. "de_mirage") is best-effort: when missing, map names are
 * simply left out.
 */
export function buildHwmHistogram(
  selfId: string,
  history: HistoryMatch[],
  maps: Map<string, string> | null,
): Map<string, HwmHistogramEntry> {
  // Guard against a Map that has been through JSON (a plain {} with no .get):
  // map names are then just empty.
  const mapIndex = maps instanceof Map ? maps : null;
  const byPlayer = new Map<string, HwmHistogramEntry>();
  for (const match of history) {
    if (match.game && match.game !== "cs2") continue;
    if (!match.teams) continue;
    const inF1 = match.teams.faction1.roster.some((p) => p.id === selfId);
    const inF2 = match.teams.faction2.roster.some((p) => p.id === selfId);
    if (!inF1 && !inF2) continue;
    const myFaction = inF1 ? "faction1" : "faction2";
    const winnerFaction = normalizeWinner(match.winner, match.teams);
    const result =
      winnerFaction === null ? undefined : winnerFaction === myFaction ? "win" : "loss";
    const endTime = match.finishedAt || match.startedAt || "";
    const map = mapIndex?.get(match.matchId) ?? "";
    const visit = (
      roster: Array<{ id: string }>,
      relation: "with" | "against",
    ): void => {
      for (const p of roster) {
        if (p.id === selfId) continue;
        let entry = byPlayer.get(p.id);
        if (!entry) {
          entry = { withCount: 0, againstCount: 0, matches: [] };
          byPlayer.set(p.id, entry);
        }
        if (relation === "with") entry.withCount++;
        else entry.againstCount++;
        entry.matches.push({ matchId: match.matchId, map, endTime, relation, result });
      }
    };
    visit(match.teams[myFaction].roster, "with");
    visit(match.teams[myFaction === "faction1" ? "faction2" : "faction1"].roster, "against");
  }
  return byPlayer;
}

/** "de_mirage" → "Mirage". */
export function hwmMapDisplay(rawMap: string): string {
  if (!rawMap) return "";
  const stripped = rawMap.toLowerCase().replace(/^(de|cs)_/, "");
  if (!stripped) return rawMap;
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

/** Per-player summary for the badge and popover. Null means no shared matches,
 *  so no badge, or that the player IS the viewer. */
export function hwmSummaryFor(
  selfId: string,
  playerId: string,
  histogram: Map<string, HwmHistogramEntry>,
): HwmSummary | null {
  if (!playerId || playerId === selfId) return null;
  const entry = histogram.get(playerId);
  if (!entry || entry.withCount + entry.againstCount === 0) return null;
  const matches = [...entry.matches].sort(
    (a, b) => parseEndTime(b.endTime) - parseEndTime(a.endTime),
  );
  const record = (relation: "with" | "against"): { wins: number; losses: number } => {
    let wins = 0;
    let losses = 0;
    for (const m of matches) {
      if (m.relation !== relation || m.result === undefined) continue;
      if (m.result === "win") wins++;
      else losses++;
    }
    return { wins, losses };
  };
  return {
    total: entry.withCount + entry.againstCount,
    withCount: entry.withCount,
    againstCount: entry.againstCount,
    withRecord: record("with"),
    againstRecord: record("against"),
    matches: matches.map((m) => ({ ...m, map: hwmMapDisplay(m.map) })),
  };
}

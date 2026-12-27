import type { HistoryMatch } from "./faceit-internal-api";
import type { HwmMatchRef, HwmSummary } from "./have-we-met-ui";
import { parseMoment } from "../../shared/rel-time";

export function parseEndTime(raw: string): number {
  return parseMoment(raw) ?? 0;
}

export interface HwmHistogramEntry {
  withCount: number;
  againstCount: number;
  matches: HwmMatchRef[];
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

export function buildHwmHistogram(
  selfId: string,
  history: HistoryMatch[],
  maps: Map<string, string> | null,
  onlyPlayerId?: string,
): Map<string, HwmHistogramEntry> {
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
    const result = winnerFaction === null ? undefined : winnerFaction === myFaction ? "win" : "loss";
    const endTime = match.finishedAt || match.startedAt || "";
    const map = mapIndex?.get(match.matchId) || match.mapId || "";
    const visit = (
      roster: Array<{
        id: string;
      }>,
      relation: "with" | "against",
    ): void => {
      for (const p of roster) {
        if (p.id === selfId || (onlyPlayerId && p.id !== onlyPlayerId)) continue;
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

export function hwmMapDisplay(rawMap: string): string {
  if (!rawMap) return "";
  const stripped = rawMap.toLowerCase().replace(/^(de|cs)_/, "");
  if (!stripped) return rawMap;
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

export function hwmSummaryFor(
  selfId: string,
  playerId: string,
  histogram: Map<string, HwmHistogramEntry>,
): HwmSummary | null {
  if (!playerId || playerId === selfId) return null;
  const entry = histogram.get(playerId);
  if (!entry || entry.withCount + entry.againstCount === 0) return null;
  const matches = [...entry.matches].sort((a, b) => parseEndTime(b.endTime) - parseEndTime(a.endTime));
  const record = (
    relation: "with" | "against",
  ): {
    wins: number;
    losses: number;
  } => {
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

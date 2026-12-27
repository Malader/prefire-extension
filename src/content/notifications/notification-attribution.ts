import { hwmSummaryFor, parseEndTime, type HwmHistogramEntry } from "../room/have-we-met-data";

export interface NotifMatchRef {
  matchId: string;
  map: string;
  endTime: string;
  relation: "with" | "against";
  result: "win" | "loss" | undefined;
}

export interface NotifAttribution {
  matches: NotifMatchRef[];
  exact: boolean;
}

export function attributeMatches(
  selfId: string,
  histogram: Map<string, HwmHistogramEntry>,
  playerId: string,
  at: number,
  matchesPlayed: number | null,
): NotifAttribution {
  const summary = hwmSummaryFor(selfId, playerId, histogram);
  // A later game with the same player cannot explain an earlier notification.
  const matches = (summary?.matches ?? []).filter((m) => {
    const finished = parseEndTime(m.endTime);
    return finished > 0 && finished <= at;
  });
  return { matches, exact: matchesPlayed !== null && matches.length === matchesPlayed };
}

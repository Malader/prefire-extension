import type { EloPoint, SeasonEloTrack, SeasonInfo } from "./faceit-internal-api";

export const CALIBRATION_MATCHES = 10;

export type SeasonPeak =
  | {
      kind: "drop";
      peak: number;
      current: number;
      drop: number;
    }
  | {
      kind: "atPeak";
      peak: number;
      current: number;
    }
  | {
      kind: "calibrating";
      played: number;
      required: number;
      carried: number | null;
      carriedSeason: number | null;
      carriedUnknown: boolean;
    };

export function pickActiveSeason(seasons: readonly SeasonInfo[]): SeasonInfo | null {
  if (seasons.length === 0) return null;
  return (
    seasons.find((s) => s.active) ?? seasons.reduce((best, s) => (s.number > best.number ? s : best))
  );
}

export function seasonStartMs(season: SeasonInfo): number | null {
  const ms = Date.parse(season.from);
  return Number.isFinite(ms) ? ms : null;
}

export function seasonNumberAt(seasons: readonly SeasonInfo[], atMs: number): number | null {
  for (const season of seasons) {
    const from = Date.parse(season.from);
    if (!Number.isFinite(from) || atMs < from) continue;
    const to = season.to ? Date.parse(season.to) : Number.POSITIVE_INFINITY;
    if (atMs <= to) return season.number;
  }
  return null;
}

export interface SeasonPeakInput {
  track: SeasonEloTrack | null;
  carried: {
    point: EloPoint | null;
  } | null;
  seasons: readonly SeasonInfo[];
}

export function buildSeasonPeak(input: SeasonPeakInput): SeasonPeak | null {
  const { track, carried, seasons } = input;
  if (!track) return null;
  // A truncated history can miss the actual peak even when the most recent ELO is known.
  if (track.complete === false) return null;
  if (track.points.length === 0) {
    if (track.seasonMatches === 0) return null;
    const point = carried?.point;
    return {
      kind: "calibrating",
      played: Math.min(track.seasonMatches, CALIBRATION_MATCHES),
      required: CALIBRATION_MATCHES,
      carried: point?.elo ?? null,
      carriedSeason: point ? seasonNumberAt(seasons, point.date) : null,
      // A failed lookup and a successful lookup with no prior rank have different labels.
      carriedUnknown: carried === null,
    };
  }
  return rankedSeasonPeak(track.points.map((p) => p.elo));
}

export function rankedSeasonPeak(history: readonly number[]): SeasonPeak | null {
  if (!history.length) return null;
  const peak = Math.max(...history);
  // The input is chronological, with the current rating last.
  const current = history[history.length - 1]!;
  if (current >= peak) return { kind: "atPeak", peak, current };
  return { kind: "drop", peak, current, drop: current - peak };
}

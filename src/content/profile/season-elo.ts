import type { PlayerSeasonElo, SeasonInfo } from "../room/faceit-internal-api";

export interface PrevSeasonLookup {
  summary: PrevSeasonSummary | null;
  scanned: number;
}

export interface PrevSeasonSummary {
  number: number;
  final: number;
  peak: number;
}

export type SeasonEloView =
  | {
      kind: "calibrating";
      seasonNumber: number;
      played: number | null;
      required: number;
      prev: PrevSeasonSummary | null;
      prevUnknown: boolean;
      prevScanned: number;
    }
  | {
      kind: "ranked";
      seasonNumber: number;
      current: number;
      peak: number;
      drop: number;
      atPeak: boolean;
    };

export function activeSeason(seasons: readonly SeasonInfo[]): SeasonInfo | null {
  if (seasons.length === 0) return null;
  const flagged = seasons.find((s) => s.active);
  if (flagged) return flagged;
  return seasons.reduce((best, s) => (s.number > best.number ? s : best));
}

export function earlierSeasons(seasons: readonly SeasonInfo[], active: SeasonInfo): SeasonInfo[] {
  return seasons.filter((s) => s.number < active.number).sort((a, b) => b.number - a.number);
}

export function summarizePrevSeason(
  info: SeasonInfo,
  data: PlayerSeasonElo | null,
): PrevSeasonSummary | null {
  if (!data || data.eloHistory === null || data.eloHistory.length === 0) return null;
  return {
    number: info.number,
    final: data.eloHistory[data.eloHistory.length - 1]!,
    peak: Math.max(...data.eloHistory),
  };
}

export interface SeasonEloInput {
  activeInfo: SeasonInfo;
  activeData: PlayerSeasonElo | null;
  prev: PrevSeasonLookup | null;
  liveElo: number | null;
}

export function buildSeasonEloView(input: SeasonEloInput): SeasonEloView | null {
  const { activeInfo, activeData, prev, liveElo } = input;
  if (!activeData) return null;
  if (activeData.isCalibrating) {
    const required = activeData.calibrationRequired ?? 10;
    return {
      kind: "calibrating",
      seasonNumber: activeInfo.number,
      played: activeData.matches === null ? null : Math.min(activeData.matches, required),
      required,
      prev: prev?.summary ?? null,
      prevUnknown: prev === null,
      prevScanned: prev?.scanned ?? 0,
    };
  }
  if (activeData.eloHistory === null || activeData.eloHistory.length === 0) return null;
  const peak = Math.max(...activeData.eloHistory);
  // A fresh profile rating can arrive before the last match appears in season history.
  const current = liveElo ?? activeData.eloHistory[activeData.eloHistory.length - 1]!;
  const atPeak = current >= peak;
  return {
    kind: "ranked",
    seasonNumber: activeInfo.number,
    current,
    peak: Math.max(peak, current),
    drop: atPeak ? 0 : current - peak,
    atPeak,
  };
}

import type { DecodedGrid } from "../../render/grid-decoder";
import { t } from "../../shared/i18n";

/**
 * Sum several decoded grids cell-by-cell into one aggregate grid. Grids whose
 * shape differs from the first are skipped. Returns null when there is nothing
 * to aggregate. `max` is recomputed as the max summed cell so renderers scale
 * the team heatmap correctly.
 */
export function sumGrids(grids: DecodedGrid[]): DecodedGrid | null {
  const valid = grids.filter((g) => g && g.shape[0] > 0 && g.shape[1] > 0);
  if (valid.length === 0) return null;
  const [rows, cols] = valid[0].shape;
  const out = new Uint16Array(rows * cols);
  for (const g of valid) {
    if (g.shape[0] !== rows || g.shape[1] !== cols) continue;
    const n = Math.min(g.cells.length, out.length);
    for (let i = 0; i < n; i++) {
      // Clamp to uint16 range to avoid overflow wrap-around.
      out[i] = Math.min(65535, out[i] + g.cells[i]);
    }
  }
  let max = 0;
  for (let i = 0; i < out.length; i++) if (out[i] > max) max = out[i];
  return { shape: [rows, cols], cells: out, max };
}

export interface ScoutPlayerLike {
  nickname: string;
  /** Opening aggression rate in 0..1, or null when unknown. */
  openingAggression: number | null;
  hasData: boolean;
}

export type PatternSeverity = "crit" | "warn" | "info";

export interface TeamPattern {
  severity: PatternSeverity;
  text: string;
  who: string;
}

/** Aggression at or above this fraction counts as an "aggressive opener". */
export const AGGRESSIVE_OPENING_THRESHOLD = 0.4;

/**
 * Derive a few human-readable, honestly-computed team-level patterns from the
 * per-player profiles already fetched.
 */
export function buildTeamPatterns(players: ScoutPlayerLike[]): TeamPattern[] {
  const patterns: TeamPattern[] = [];
  const withData = players.filter((p) => p.hasData && p.openingAggression !== null);

  if (withData.length === 0) {
    return patterns;
  }

  // 1) How many play aggressive openings.
  const aggressive = withData.filter(
    (p) => (p.openingAggression ?? 0) >= AGGRESSIVE_OPENING_THRESHOLD,
  );
  if (aggressive.length >= 2) {
    patterns.push({
      severity: aggressive.length >= 3 ? "crit" : "warn",
      text: t("team.patternAggressive", {
        count: aggressive.length,
        total: players.length,
      }),
      who: aggressive
        .map((p) => p.nickname)
        .slice(0, 3)
        .join(" · "),
    });
  }

  // 2) Single most aggressive opener.
  const top = [...withData].sort(
    (a, b) => (b.openingAggression ?? 0) - (a.openingAggression ?? 0),
  )[0];
  if (top && (top.openingAggression ?? 0) >= AGGRESSIVE_OPENING_THRESHOLD) {
    patterns.push({
      severity: "info",
      text: t("team.patternTopOpener", {
        name: top.nickname,
        pct: Math.round((top.openingAggression ?? 0) * 100),
      }),
      who: top.nickname,
    });
  }

  return patterns;
}

export interface TeamEloSummary {
  sum: number;
  avg: number;
  /** How many of the roster's ELO values were actually known (≤ roster size). */
  known: number;
}

/**
 * Total + average ELO of one team from whatever per-player values the DOM
 * scrape produced. Partial rosters are summarized over the KNOWN values only
 * (`known` says how many), an unknown ELO must not drag the average down as
 * a zero. Null when no ELO is known at all (badge stays hidden).
 */
export function teamEloSummary(
  elos: Array<number | null | undefined>,
): TeamEloSummary | null {
  const known = elos.filter(
    (e): e is number => typeof e === "number" && Number.isFinite(e) && e > 0,
  );
  if (known.length === 0) return null;
  const sum = known.reduce((s, e) => s + e, 0);
  return { sum, avg: Math.round(sum / known.length), known: known.length };
}

/** FACEIT CS2 ELO → skill level (official thresholds). The team badge derives
 *  its level icon from the AVERAGE ELO, averaging the level numbers would
 *  show lvl 9 next to a 2100+ avg ELO, which reads as a bug. */
const LEVEL_ELO_FLOORS = [1, 501, 751, 901, 1051, 1201, 1351, 1531, 1751, 2001] as const;

export function levelForElo(elo: number): number {
  let level = 1;
  for (let i = 0; i < LEVEL_ELO_FLOORS.length; i++) {
    if (elo >= LEVEL_ELO_FLOORS[i]) level = i + 1;
  }
  return level;
}

/** Read a numeric field from a loosely-typed profile sub-object. */
export function readNumber(
  obj: Record<string, unknown> | null | undefined,
  key: string,
): number | null {
  if (!obj) return null;
  const v = obj[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

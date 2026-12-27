export const STATS_STORAGE_KEY = "prefire.statsCache.v1";
export const STATS_TTL_MS = 30 * 60 * 1_000;

export function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

export interface LifetimeStats {
  matches: number | null;
  winrate: number | null;
  kills: number | null;
  kd: number | null;
}

export function parseLifetimeBlock(raw: unknown): LifetimeStats | null {
  if (!raw || typeof raw !== "object") return null;
  // The summary and the Steam widget use the same compact FACEIT fields.
  const fields = raw as Record<string, unknown>;
  const matches = num(fields.m1);
  const winrate = num(fields.k6);
  const kills = num(fields.k1);
  const kd = num(fields.k5);
  if (matches === null && winrate === null && kills === null && kd === null) return null;
  return {
    matches: matches === null ? null : Math.round(matches),
    winrate: winrate === null ? null : Math.round(winrate),
    kills: kills === null ? null : Math.round(kills),
    kd: kd === null ? null : Math.round(kd * 100) / 100,
  };
}

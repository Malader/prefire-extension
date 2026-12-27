import { tierScore } from "./stat-tiers";
import type { MatchRound, TimeStatsMatch } from "./faceit-internal-api";

export const SHAKY_SPREAD = 40;

export type FormVerdict = "hot" | "good" | "steady" | "cold" | "shaky";

export interface RecentForm {
  matches: number;
  wins: number;
  losses: number;
  daysAgo: number;
  capped: boolean;
  kd: number | null;
  kr: number | null;
  winrate: number | null;
  rating: number | null;
  kdSpread: number | null;
  krSpread: number | null;
  verdict: FormVerdict | null;
}

export interface DatedMatch {
  matchId: string;
  at: number | null;
  win: boolean | null;
  rating: number | null;
  kd: number | null;
  kr: number | null;
}

function collapseMaps(items: DatedMatch[]): DatedMatch[] {
  const groups = new Map<string | number, DatedMatch[]>();
  items.forEach((item, index) => {
    // Keep unidentified maps separate. Grouping by an empty ID would merge unrelated matches.
    const key = item.matchId || index;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  });

  const out: DatedMatch[] = [];
  for (const group of groups.values()) {
    let wins = 0;
    let losses = 0;
    let unknown = false;
    let at: number | null = null;
    const totals: Record<"rating" | "kd" | "kr", [sum: number, count: number]> = {
      rating: [0, 0],
      kd: [0, 0],
      kr: [0, 0],
    };

    const add = (key: "rating" | "kd" | "kr", v: number | null): void => {
      if (v === null || !Number.isFinite(v) || v < 0) return;
      totals[key][0] += v;
      totals[key][1] += 1;
    };

    const mean = (key: "rating" | "kd" | "kr"): number | null => {
      const [sum, count] = totals[key];
      return count > 0 ? sum / count : null;
    };

    for (const m of group) {
      if (m.win === true) wins++;
      else if (m.win === false) losses++;
      else unknown = true;
      if (m.at !== null && (at === null || m.at > at)) at = m.at;
      add("rating", m.rating);
      add("kd", m.kd);
      add("kr", m.kr);
    }
    out.push({
      matchId: group[0].matchId,
      at,
      win: unknown || wins === losses ? null : wins > losses,
      rating: mean("rating"),
      kd: mean("kd"),
      kr: mean("kr"),
    });
  }
  return out;
}

function isoToMs(raw: string | null): number | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return null;
  return ms > 0 ? ms : null;
}

export function datedFromRounds(rounds: MatchRound[] | null): DatedMatch[] | null {
  if (!rounds) return null;
  return collapseMaps(
    rounds.map((r) => ({
      matchId: r.matchId,
      at: isoToMs(r.endTime),
      win: r.win,
      rating: r.rating,
      kd: r.kd,
      kr: r.kr,
    })),
  );
}

export function datedFromTimeStats(time: TimeStatsMatch[] | null): DatedMatch[] | null {
  if (!time) return null;
  return collapseMaps(
    time.map((m) => ({
      matchId: m.matchId,
      at: m.date !== null && m.date > 0 ? m.date : null,
      win: m.win,
      rating: null,
      kd: m.kd,
      kr: m.kr,
    })),
  );
}

export function formHistory(
  rounds: MatchRound[] | null,
  time: TimeStatsMatch[] | null,
  limit: number,
): {
  dated: DatedMatch[] | null;
  truncated: boolean;
} {
  const primary = datedFromRounds(rounds);
  const fallback = datedFromTimeStats(time);
  const latest = (list: DatedMatch[] | null) =>
    list?.reduce<DatedMatch | null>((best, m) => ((m.at ?? 0) > (best?.at ?? 0) ? m : best), null);
  // Prefer round details for the same match, even if the two feeds timestamp it differently.
  const lastRound = latest(primary);
  const lastTime = latest(fallback);
  if (
    lastTime &&
    (!lastRound || (lastRound.matchId !== lastTime.matchId && (lastTime.at ?? 0) > (lastRound.at ?? 0)))
  ) {
    return { dated: fallback, truncated: (time?.length ?? 0) >= limit };
  }
  return { dated: primary, truncated: (rounds?.length ?? 0) >= limit };
}

export const DAY_START_HOUR = 5;

function gamingDayStart(ms: number): number {
  // Use local calendar dates so the boundary stays at the same hour across daylight saving changes.
  const start = new Date(ms);
  start.setHours(DAY_START_HOUR, 0, 0, 0);
  if (start.getTime() > ms) start.setDate(start.getDate() - 1);
  return start.getTime();
}

export function daysAgo(at: number, now: number): number {
  return Math.max(0, Math.round((gamingDayStart(now) - gamingDayStart(at)) / 86_400_000));
}

function meanAndSpread(values: number[]): {
  mean: number | null;
  spread: number | null;
} {
  if (values.length === 0) return { mean: null, spread: null };
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  if (values.length < 2 || mean <= 0) return { mean, spread: null };
  const variance = values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / values.length;
  return { mean, spread: (Math.sqrt(variance) / mean) * 100 };
}

function round2(n: number | null): number | null {
  return n === null ? null : Math.round(n * 100) / 100;
}

function round1(n: number | null): number | null {
  return n === null ? null : Math.round(n * 10) / 10;
}

function matchForm(match: DatedMatch): Exclude<FormVerdict, "shaky"> | null {
  const tiers: number[] = [];
  for (const key of ["kd", "kr", "rating"] as const) {
    const value = match[key];
    if (value !== null && Number.isFinite(value) && value >= 0) {
      tiers.push(tierScore(key, value));
    }
  }
  if (tiers.length < 2) return null;
  if (tiers.filter((v) => v === 3).length >= 2) return "hot";
  if (tiers.filter((v) => v >= 2).length >= 2) return "good";
  if (tiers.filter((v) => v === 0).length >= 2) return "cold";
  return "steady";
}

function formVerdict(matches: DatedMatch[], kdSpread: number | null): FormVerdict | null {
  const counts = { hot: 0, good: 0, steady: 0, cold: 0 };
  let rated = 0;
  for (const match of matches) {
    const tier = matchForm(match);
    if (!tier) continue;
    counts[tier]++;
    rated++;
  }
  const required = Math.ceil((2 * matches.length) / 3);
  if (rated === 0 || rated < required) return null;
  const strong = counts.hot + counts.good;
  if (counts.hot >= required) return "hot";
  if (strong >= required) return "good";
  if (counts.cold >= required) return "cold";
  if (strong > 0 && counts.cold > 0) return "shaky";
  if (kdSpread !== null && kdSpread >= SHAKY_SPREAD) return "shaky";
  return "steady";
}

export function computeRecentForm(
  matches: DatedMatch[] | null,
  now: number,
  sourceTruncated = false,
): RecentForm | null {
  if (!matches || matches.length === 0) return null;
  const dated = matches.filter(
    (
      m,
    ): m is DatedMatch & {
      at: number;
    } => m.at !== null && Number.isFinite(m.at) && m.at > 0 && m.at <= now,
  );
  if (dated.length === 0) return null;
  const latest = dated.reduce((max, m) => Math.max(max, m.at), 0);
  const day = daysAgo(latest, now);
  const start = gamingDayStart(latest);
  const sameDay = dated.filter((m) => m.at >= start);
  let wins = 0;
  let losses = 0;
  const ratings: number[] = [];
  const kds: number[] = [];
  const krs: number[] = [];
  for (const m of sameDay) {
    if (m.win === true) wins += 1;
    else if (m.win === false) losses += 1;
    if (m.rating !== null) ratings.push(m.rating);
    if (m.kd !== null) kds.push(m.kd);
    if (m.kr !== null) krs.push(m.kr);
  }
  const ratingStats = meanAndSpread(ratings);
  const kdStats = meanAndSpread(kds);
  const krStats = meanAndSpread(krs);
  const rating = round2(ratingStats.mean);
  const kdSpread = round1(kdStats.spread);
  const decided = wins + losses;
  const metrics = {
    kd: round2(kdStats.mean),
    kr: round2(krStats.mean),
    winrate: decided > 0 ? Math.round((wins / decided) * 100) : null,
    rating,
    kdSpread,
  };
  return {
    matches: sameDay.length,
    wins,
    losses,
    daysAgo: day,
    // The day may extend beyond the sample only if every available match falls on that day.
    capped: sourceTruncated && sameDay.length === matches.length,
    ...metrics,
    krSpread: round1(krStats.spread),
    verdict: formVerdict(sameDay, kdStats.spread),
  };
}

export function accountAgeDays(activatedAt: string | null, now: number): number | null {
  const ms = isoToMs(activatedAt);
  if (ms === null) return null;
  return Math.max(0, Math.floor((now - ms) / 86_400_000));
}

export interface AgeLabel {
  unit: "today" | "day" | "month" | "year";
  value: number;
}

export function accountAgeLabel(days: number): AgeLabel {
  if (days <= 0) return { unit: "today", value: 0 };
  if (days < 30) return { unit: "day", value: days };
  if (days < 365) return { unit: "month", value: Math.min(11, Math.floor(days / 30)) };
  return { unit: "year", value: Math.floor(days / 365) };
}

export type AgeTier = "new" | "young" | "established";

export function accountAgeTier(days: number): AgeTier {
  if (days < 30) return "new";
  if (days < 90) return "young";
  return "established";
}

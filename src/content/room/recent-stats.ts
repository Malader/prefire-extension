/**
 * Pure aggregation for the per-player stats row.
 *
 *   - match-rounds (MatchRound) is the PRIMARY source for the WHOLE row: kills,
 *     K/D, K/R, damage per round for ADR, wins, RWS and rating. This family is
 *     not used by FACEIT'S OWN PAGES, so these requests do not eat into the
 *     budget of the profile widgets, which read from stats/time;
 *   - stats/time (TimeStatsMatch) is the FALLBACK, used only while match-rounds
 *     is in cooldown. It provides everything except RWS and rating, which are
 *     not in that payload and arrive later on resume;
 *   - the bulk lifetime endpoint provides the total match count, one request
 *     for the whole roster.
 *
 * Every metric is the arithmetic MEAN of the per-match values, with missing
 * values excluded from the denominator. No DOM and no network: unit-tested
 * directly.
 */

import type { MatchRound, TimeStatsMatch } from "./faceit-internal-api";

export interface RecentStats {
  /** Lifetime matches, from the bulk lifetime endpoint. Null renders a dash. */
  matchesTotal: number | null;
  /** Matches in the aggregated window: the "last N matches" caption. */
  sample: number;
  /** 0-100, rounded. Null means the source was unavailable and shows a dash. */
  winrate: number | null;
  kills: number | null;
  kd: number | null;
  kr: number | null;
  adr: number | null;
  /** Mean RWS over rounds that carry it; null when unavailable. */
  rws: number | null;
  /** Mean faceit_rating over rounds that carry it; null when unavailable. */
  rating: number | null;
}

/** The current win or loss streak, counted back from the MOST RECENT match.
 *  Its type is set by the last match's result and the first different result
 *  ends the count; capped=true means the whole sample is one unbroken run,
 *  which is drawn as "N+".
 *
 *  Counted by MATCHES rather than by map rounds: match-rounds records are
 *  per-map, so a best-of-three or best-of-five yields two or three consecutive
 *  records sharing one match id. Iterating those raw would break a "streak"
 *  inside a single won match, so they are grouped here instead. A match's
 *  result is the majority of its maps; a draw, or an unknown outcome on any
 *  map, leaves the match undecided and ends the streak, which is more honest
 *  than counting it as a loss. */
export interface Streak {
  type: "win" | "loss";
  count: number;
  capped: boolean;
}

/** Consecutive map rounds sharing one match id → the match result (map
 *  majority). */
function matchResults(rounds: MatchRound[]): Array<boolean | null> {
  const results: Array<boolean | null> = [];
  for (let i = 0; i < rounds.length; ) {
    const id = rounds[i].matchId;
    let wins = 0;
    let losses = 0;
    let unknown = false;
    for (; i < rounds.length && rounds[i].matchId === id; i++) {
      if (rounds[i].win === true) wins++;
      else if (rounds[i].win === false) losses++;
      else unknown = true;
    }
    results.push(unknown || wins === losses ? null : wins > losses);
  }
  return results;
}

export function computeStreak(rounds: MatchRound[] | null): Streak | null {
  if (!rounds || rounds.length === 0) return null;
  const results = matchResults(rounds);
  const first = results[0];
  if (first === null || first === undefined) return null;
  let count = 0;
  for (const r of results) {
    if (r !== first) break;
    count += 1;
  }
  return { type: first ? "win" : "loss", count, capped: count === results.length };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

export function computeRecentStats(
  time: TimeStatsMatch[] | null,
  rounds: MatchRound[] | null,
  matchesTotal: number | null = null,
): RecentStats | null {
  const hasTime = time !== null && time.length > 0;
  const hasRounds = rounds !== null && rounds.length > 0;
  if (!hasTime && !hasRounds && matchesTotal === null) return null;

  // match-rounds is the primary source for the row and does not compete with
  // the budget of FACEIT's own pages; stats/time is the fallback while it is in
  // cooldown.
  let winrate: number | null = null;
  let kills: number | null = null;
  let kd: number | null = null;
  let kr: number | null = null;
  let adr: number | null = null;
  let sample = 0;
  if (hasRounds) {
    const distinct = new Set(rounds.map((r) => r.matchId));
    sample = distinct.size;
    const winsKnown = rounds.filter((r) => r.win !== null);
    winrate =
      winsKnown.length > 0
        ? Math.round((winsKnown.filter((r) => r.win).length / winsKnown.length) * 100)
        : null;
    const k = mean(rounds.map((r) => r.kills));
    const d = mean(rounds.map((r) => r.kd));
    const r2 = mean(rounds.map((r) => r.kr));
    const a = mean(
      rounds.map((r) => (r.roundsPlayed > 0 ? r.damage / r.roundsPlayed : 0)),
    );
    kills = k === null ? null : Math.round(k);
    kd = d === null ? null : round2(d);
    kr = r2 === null ? null : round2(r2);
    adr = a === null ? null : Math.round(a);
  } else if (hasTime) {
    sample = time.length;
    const wins = time.filter((m) => m.win === true).length;
    winrate = Math.round((wins / time.length) * 100);
    const k = mean(time.map((m) => m.kills).filter((v): v is number => v !== null));
    const d = mean(time.map((m) => m.kd).filter((v): v is number => v !== null));
    const r = mean(time.map((m) => m.kr).filter((v): v is number => v !== null));
    const a = mean(time.map((m) => m.adr).filter((v): v is number => v !== null));
    kills = k === null ? null : Math.round(k);
    kd = d === null ? null : round2(d);
    kr = r === null ? null : round2(r);
    adr = a === null ? null : Math.round(a);
  }

  // RWS and rating exist ONLY in match-rounds.
  let rws: number | null = null;
  let rating: number | null = null;
  if (hasRounds) {
    if (sample === 0) sample = new Set(rounds.map((r) => r.matchId)).size;
    const rwsMean = mean(rounds.map((r) => r.rws).filter((v): v is number => v !== null));
    const ratingMean = mean(
      rounds.map((r) => r.rating).filter((v): v is number => v !== null),
    );
    rws = rwsMean === null ? null : round1(rwsMean);
    rating = ratingMean === null ? null : round2(ratingMean);
  }

  return { matchesTotal, sample, winrate, kills, kd, kr, adr, rws, rating };
}

// "Have we met?" is no longer computed from match-rounds: intersecting two
// 30-match windows almost never found a shared match. It is derived from the
// viewer's own history with rosters instead (have-we-met-data.ts).

/** "1562" → "1,562", the stats row uses the screenshot's thousands format. */
export function formatMatchesTotal(n: number): string {
  return n.toLocaleString("en-US");
}

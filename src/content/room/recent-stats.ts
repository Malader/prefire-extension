import type { MatchRound, TimeStatsMatch } from "./faceit-internal-api";

export interface RecentStats {
  scope?: "career";
  matchesTotal: number | null;
  sample: number;
  winrate: number | null;
  kills: number | null;
  kd: number | null;
  kr: number | null;
  adr: number | null;
  rws: number | null;
  rating: number | null;
}

export interface Streak {
  type: "win" | "loss";
  count: number;
  capped: boolean;
}

// Adjacent maps from one series count as one result. A tie or an unknown outcome breaks the streak.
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
  for (const result of results) {
    if (result !== first) break;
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
  let winrate: number | null = null;
  let kills: number | null = null;
  let kd: number | null = null;
  let kr: number | null = null;
  let adr: number | null = null;
  let sample = 0;
  // The sample label counts distinct matches. Each map still contributes to the metric averages.
  if (hasRounds) {
    const distinct = new Set(rounds.map((r) => r.matchId));
    sample = distinct.size;

    const decidedMaps = rounds.filter((round) => round.win !== null);
    winrate =
      decidedMaps.length > 0
        ? Math.round((decidedMaps.filter((r) => r.win).length / decidedMaps.length) * 100)
        : null;

    const meanKills = mean(rounds.map((r) => r.kills));
    const meanKd = mean(rounds.map((r) => r.kd));
    const meanKr = mean(rounds.map((r) => r.kr));
    const meanAdr = mean(rounds.map((r) => (r.roundsPlayed > 0 ? r.damage / r.roundsPlayed : 0)));
    kills = meanKills === null ? null : Math.round(meanKills);
    kd = meanKd === null ? null : round2(meanKd);
    kr = meanKr === null ? null : round2(meanKr);
    adr = meanAdr === null ? null : Math.round(meanAdr);
  } else if (hasTime) {
    sample = time.length;

    const wins = time.filter((m) => m.win === true).length;
    winrate = Math.round((wins / time.length) * 100);

    const meanKills = mean(time.map((m) => m.kills).filter((v): v is number => v !== null));
    const meanKd = mean(time.map((m) => m.kd).filter((v): v is number => v !== null));
    const meanKr = mean(time.map((m) => m.kr).filter((v): v is number => v !== null));
    const meanAdr = mean(time.map((m) => m.adr).filter((v): v is number => v !== null));
    kills = meanKills === null ? null : Math.round(meanKills);
    kd = meanKd === null ? null : round2(meanKd);
    kr = meanKr === null ? null : round2(meanKr);
    adr = meanAdr === null ? null : Math.round(meanAdr);
  }
  let rws: number | null = null;
  let rating: number | null = null;
  if (hasRounds) {
    // Some matches omit these fields. Averaging only reported values keeps missing data distinct from zero.
    const rwsMean = mean(rounds.map((r) => r.rws).filter((v): v is number => v !== null));
    const ratingMean = mean(rounds.map((r) => r.rating).filter((v): v is number => v !== null));
    rws = rwsMean === null ? null : round1(rwsMean);
    rating = ratingMean === null ? null : round2(ratingMean);
  }
  return { matchesTotal, sample, winrate, kills, kd, kr, adr, rws, rating };
}

export function formatMatchesTotal(n: number): string {
  return n.toLocaleString("en-US");
}

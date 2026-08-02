import { describe, expect, it } from "vitest";

import type { MatchRound, TimeStatsMatch } from "../../src/content/room/faceit-internal-api";
import { computeRecentStats, formatMatchesTotal } from "../../src/content/room/recent-stats";

function timeMatch(partial: Partial<TimeStatsMatch>): TimeStatsMatch {
  return { win: false, kills: 15, kd: 1, kr: 0.7, adr: 75, map: null, ...partial };
}

function round(partial: Partial<MatchRound>): MatchRound {
  const base = {
    matchId: "1-m",
    roundNumber: 1,
    win: false,
    kills: 0,
    deaths: 0,
    damage: 0,
    roundsPlayed: 24,
    rws: null,
    rating: null,
    map: null,
    ...partial,
  };
  return {
    ...base,
    kd: partial.kd ?? (base.deaths > 0 ? base.kills / base.deaths : base.kills),
    kr: partial.kr ?? base.kills / base.roundsPlayed,
  };
}

describe("computeRecentStats — the split across sources", () => {
  it("returns null when no source delivered anything", () => {
    expect(computeRecentStats(null, null)).toBeNull();
    expect(computeRecentStats([], [])).toBeNull();
  });

  it("match-rounds is the PRIMARY source of every cell, and does not compete with FACEIT's own page budget", () => {
    const time = [
      // The fallback source is present but ignored while rounds are available.
      timeMatch({ win: true, kills: 99, kd: 9, kr: 9, adr: 999 }),
    ];
    const rounds = [
      round({ matchId: "a", win: true, kills: 20, deaths: 10, damage: 2400, roundsPlayed: 24, rws: 12, rating: 1.3 }),
      round({ matchId: "b", win: false, kills: 10, deaths: 20, damage: 1300, roundsPlayed: 26, rws: 8, rating: 0.9 }),
    ];
    const s = computeRecentStats(time, rounds, 814)!;
    expect(s.matchesTotal).toBe(814);
    expect(s.sample).toBe(2);
    expect(s.winrate).toBe(50);
    expect(s.kills).toBe(15);
    expect(s.kd).toBe(1.25); // the mean of the per-match 2.0 and 0.5, from rounds
    expect(s.adr).toBe(75); // (100 + 50) / 2, from rounds, not the 999 from time stats
    expect(s.rws).toBe(10);
    expect(s.rating).toBe(1.1);
  });

  it("rounds unavailable → RWS and rating dashes, the rest still renders", () => {
    const s = computeRecentStats([timeMatch({ win: true })], null, 100)!;
    expect(s.winrate).toBe(100);
    expect(s.kills).toBe(15);
    expect(s.adr).toBe(75);
    expect(s.rws).toBeNull();
    expect(s.rating).toBeNull();
  });

  it("stats/time unavailable → its cells come from rounds as a fallback", () => {
    const rounds = [
      round({ matchId: "a", win: true, kills: 20, deaths: 10, damage: 2400, roundsPlayed: 24, rws: 12, rating: 1.3 }),
      round({ matchId: "b", win: false, kills: 10, deaths: 20, damage: 1300, roundsPlayed: 26, rws: 8, rating: 0.9 }),
    ];
    const s = computeRecentStats(null, rounds)!;
    expect(s.winrate).toBe(50);
    expect(s.kills).toBe(15);
    expect(s.kd).toBe(1.25); // the mean of the per-match 2.0 and 0.5
    expect(s.adr).toBe(75); // (100 + 50) / 2
    expect(s.rws).toBe(10);
    expect(s.rating).toBe(1.1);
  });

  it("NaN-safe: null metric values drop out of THEIR mean only", () => {
    const time = [
      timeMatch({ kills: 20, adr: null }),
      timeMatch({ kills: null, adr: 80 }),
    ];
    const s = computeRecentStats(time, null)!;
    expect(s.kills).toBe(20);
    expect(s.adr).toBe(80);
  });

  it("only matchesTotal known → row with a lone Matches value", () => {
    const s = computeRecentStats(null, null, 814)!;
    expect(s.matchesTotal).toBe(814);
    expect(s.winrate).toBeNull();
    expect(s.rating).toBeNull();
  });
});

describe("formatMatchesTotal", () => {
  it("uses the thousands separator from the reference screenshot", () => {
    expect(formatMatchesTotal(1562)).toBe("1,562");
    expect(formatMatchesTotal(308)).toBe("308");
  });
});

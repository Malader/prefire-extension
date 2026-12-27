import assert from "node:assert/strict";
import test from "node:test";

import { computeRecentStats, computeStreak } from "../src/content/room/recent-stats.ts";
import { parseLifetimeBlock } from "../src/shared/faceit-stats.ts";

function mapResult(matchId, win, values = {}) {
  return {
    matchId,
    win,
    kills: 16,
    kd: 1.2,
    kr: 0.8,
    damage: 1500,
    roundsPlayed: 20,
    rating: null,
    rws: null,
    ...values,
  };
}

test("a best-of-three series counts once in the streak but all maps contribute to averages", () => {
  const games = [
    mapResult("final", true, { kills: 24 }),
    mapResult("final", false, { kills: 12 }),
    mapResult("final", true, { kills: 20 }),
    mapResult("previous", false, { kills: 8 }),
  ];
  assert.deepEqual(computeStreak(games), { type: "win", count: 1, capped: false });
  const stats = computeRecentStats(null, games);
  assert.equal(stats.sample, 2);
  assert.equal(stats.kills, 16);
});

test("an undecided series breaks a streak", () => {
  const games = [mapResult("latest", true), mapResult("ongoing", null), mapResult("earlier", true)];
  assert.deepEqual(computeStreak(games), { type: "win", count: 1, capped: false });
  assert.equal(computeStreak(games.slice(1)), null);
});

test("missing metrics stay out of the denominator and reported zeros count", () => {
  const stats = computeRecentStats(null, [
    mapResult("first", true, { rating: 1.2, rws: 10 }),
    mapResult("second", false, { rws: 0 }),
    mapResult("third", null),
  ]);
  assert.equal(stats.rating, 1.2);
  assert.equal(stats.rws, 5);
  assert.equal(stats.winrate, 50);
});

test("a missing career record and a player with no matches have different states", () => {
  assert.equal(parseLifetimeBlock({}), null);
  assert.equal(computeRecentStats(null, null), null);
  const career = parseLifetimeBlock({ m1: "0" });
  const stats = computeRecentStats(null, null, career.matches);
  assert.equal(stats.matchesTotal, 0);
  assert.equal(stats.winrate, null);
});

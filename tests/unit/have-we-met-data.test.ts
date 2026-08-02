import { describe, expect, it } from "vitest";

import type { HistoryMatch } from "../../src/content/room/faceit-internal-api";
import {
  buildHwmHistogram,
  hwmMapDisplay,
  hwmSummaryFor,
  parseEndTime,
} from "../../src/content/room/have-we-met-data";

const SELF = "self-id";

function match(partial: Partial<HistoryMatch> & { matchId: string }): HistoryMatch {
  return {
    game: "cs2",
    startedAt: "2026-07-01T10:00:00+0000",
    finishedAt: "2026-07-01T11:00:00+0000",
    winner: "",
    teams: {
      faction1: { id: "f1", roster: [{ id: SELF, nickname: "me" }, { id: "mate", nickname: "mate" }] },
      faction2: { id: "f2", roster: [{ id: "enemy", nickname: "enemy" }] },
    },
    ...partial,
  };
}

describe("buildHwmHistogram — together vs against, and W/L from the viewer's own history", () => {
  it("teammates count as WITH, the other faction as AGAINST", () => {
    const h = buildHwmHistogram(SELF, [match({ matchId: "m1" })], null);
    expect(h.get("mate")).toMatchObject({ withCount: 1, againstCount: 0 });
    expect(h.get("enemy")).toMatchObject({ withCount: 0, againstCount: 1 });
    expect(h.has(SELF)).toBe(false);
  });

  it("normalizes winner by faction NAME and by faction ID; unknown → undefined result", () => {
    const h = buildHwmHistogram(
      SELF,
      [
        match({ matchId: "w1", winner: "faction1" }), // we won
        match({ matchId: "w2", winner: "f2" }), // lost (winner is a faction id)
        match({ matchId: "w3", winner: "" }), // a match in progress, no result
      ],
      null,
    );
    const mate = h.get("mate")!;
    const results = new Map(mate.matches.map((m) => [m.matchId, m.result]));
    expect(results.get("w1")).toBe("win");
    expect(results.get("w2")).toBe("loss");
    expect(results.get("w3")).toBeUndefined();
  });

  it("skips non-cs2 games, rosterless matches and matches without the viewer", () => {
    const h = buildHwmHistogram(
      SELF,
      [
        match({ matchId: "csgo", game: "csgo" }),
        match({ matchId: "noteams", teams: null }),
        match({
          matchId: "stranger",
          teams: {
            faction1: { id: "a", roster: [{ id: "x", nickname: "x" }] },
            faction2: { id: "b", roster: [{ id: "y", nickname: "y" }] },
          },
        }),
      ],
      null,
    );
    expect(h.size).toBe(0);
  });

  it("attaches map names from the stats index (best-effort)", () => {
    const maps = new Map([["m1", "de_mirage"]]);
    const h = buildHwmHistogram(SELF, [match({ matchId: "m1" })], maps);
    expect(h.get("mate")!.matches[0].map).toBe("de_mirage");
  });
});

describe("hwmSummaryFor — the summary for the badge and popover", () => {
  it("null for the viewer themselves and for players never met", () => {
    const h = buildHwmHistogram(SELF, [match({ matchId: "m1" })], null);
    expect(hwmSummaryFor(SELF, SELF, h)).toBeNull();
    expect(hwmSummaryFor(SELF, "never-met", h)).toBeNull();
  });

  it("counts, W/L records per relation and newest-first ordering", () => {
    const h = buildHwmHistogram(
      SELF,
      [
        match({ matchId: "old", winner: "faction1", finishedAt: "2026-07-01T10:00:00+0000" }),
        match({ matchId: "new", winner: "f2", finishedAt: "2026-07-20T10:00:00+0000" }),
      ],
      new Map([
        ["old", "de_mirage"],
        ["new", "de_dust2"],
      ]),
    );
    const s = hwmSummaryFor(SELF, "mate", h)!;
    expect(s.total).toBe(2);
    expect(s.withCount).toBe(2);
    expect(s.againstCount).toBe(0);
    expect(s.withRecord).toEqual({ wins: 1, losses: 1 });
    expect(s.againstRecord).toEqual({ wins: 0, losses: 0 });
    expect(s.matches.map((m) => m.matchId)).toEqual(["new", "old"]);
    expect(s.matches.map((m) => m.map)).toEqual(["Dust2", "Mirage"]);
  });
});

describe("parseEndTime / hwmMapDisplay", () => {
  it("parses ISO, epoch seconds and epoch millis; garbage → 0", () => {
    expect(parseEndTime("2026-07-01T10:00:00+0000")).toBeGreaterThan(1e12);
    expect(parseEndTime("1753791600")).toBe(1753791600000);
    expect(parseEndTime("1753791600000")).toBe(1753791600000);
    expect(parseEndTime("mystery")).toBe(0);
    expect(parseEndTime("")).toBe(0);
  });

  it("strips the de_/cs_ prefix and capitalizes", () => {
    expect(hwmMapDisplay("de_mirage")).toBe("Mirage");
    expect(hwmMapDisplay("cs_office")).toBe("Office");
    expect(hwmMapDisplay("")).toBe("");
  });
});

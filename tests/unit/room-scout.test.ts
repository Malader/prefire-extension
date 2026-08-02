import { describe, expect, it } from "vitest";
import { parseMatchIdFromUrl } from "../../src/content/room/room-detector";
import { faceitMapToDisplay, resolveBackendMapName } from "../../src/shared/constants";
import {
  buildTeamPatterns,
  readNumber,
  sumGrids,
  type ScoutPlayerLike,
} from "../../src/content/room/team-aggregate";
import type { DecodedGrid } from "../../src/render/grid-decoder";

describe("parseMatchIdFromUrl", () => {
  it("extracts the match id from a room URL", () => {
    expect(
      parseMatchIdFromUrl(
        "https://www.faceit.com/ru/cs2/room/1-cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      ),
    ).toBe("1-cccccccc-cccc-4ccc-8ccc-cccccccccccc");
  });
  it("works for other languages and trailing segments", () => {
    expect(parseMatchIdFromUrl("https://www.faceit.com/en/cs2/room/1-abc/scoreboard")).toBe(
      "1-abc",
    );
  });
  it("returns null for non-room or non-faceit URLs", () => {
    expect(parseMatchIdFromUrl("https://www.faceit.com/en/players/z3ncore")).toBeNull();
    expect(parseMatchIdFromUrl("https://example.com/en/cs2/room/1-abc")).toBeNull();
  });
});

describe("faceitMapToDisplay", () => {
  it("maps known and generic ids", () => {
    expect(faceitMapToDisplay("de_mirage")).toBe("Mirage");
    expect(faceitMapToDisplay("de_dust2")).toBe("Dust2");
    expect(faceitMapToDisplay("de_ancient")).toBe("Ancient");
  });
});

describe("resolveBackendMapName", () => {
  it("matches a faceit id to a backend display name case-insensitively", () => {
    expect(resolveBackendMapName("de_mirage", ["Mirage", "Nuke"])).toBe("Mirage");
    expect(resolveBackendMapName("de_nuke", ["mirage", "nuke"])).toBe("nuke");
  });
  it("returns null when nothing matches", () => {
    expect(resolveBackendMapName("de_vertigo", ["Mirage", "Nuke"])).toBeNull();
  });
});

function grid(cells: number[], rows: number, cols: number): DecodedGrid {
  const arr = new Uint16Array(cells);
  let max = 0;
  for (const v of arr) if (v > max) max = v;
  return { shape: [rows, cols], cells: arr, max };
}

describe("sumGrids", () => {
  it("returns null for no grids", () => {
    expect(sumGrids([])).toBeNull();
  });
  it("sums cells and recomputes max", () => {
    const g = sumGrids([grid([1, 2, 0, 0], 2, 2), grid([3, 0, 0, 5], 2, 2)]);
    expect(g).not.toBeNull();
    expect(Array.from(g!.cells)).toEqual([4, 2, 0, 5]);
    expect(g!.max).toBe(5);
  });
  it("skips grids whose shape differs from the first", () => {
    const g = sumGrids([grid([1, 1], 1, 2), grid([9, 9, 9, 9], 2, 2)]);
    expect(Array.from(g!.cells)).toEqual([1, 1]);
  });
});

describe("buildTeamPatterns", () => {
  const p = (nickname: string, agg: number | null, hasData = true): ScoutPlayerLike => ({
    nickname,
    openingAggression: agg,
    hasData,
  });
  it("flags a critical pattern when 3+ players are aggressive openers", () => {
    const pats = buildTeamPatterns([
      p("a", 0.6),
      p("b", 0.5),
      p("c", 0.45),
      p("d", 0.1),
      p("e", 0.2),
    ]);
    expect(pats[0].severity).toBe("crit");
    expect(pats.some((x) => x.text.toLowerCase().includes("агрессивный опенинг"))).toBe(true);
  });
  it("does not emit a missing-profile notice when some players lack data", () => {
    const pats = buildTeamPatterns([p("a", 0.6), p("x", null, false)]);
    expect(pats.some((x) => x.text.includes("no profile"))).toBe(false);
    expect(pats.some((x) => x.text.includes("scout manually"))).toBe(false);
  });
  it("returns nothing when no player has data", () => {
    expect(buildTeamPatterns([p("x", null, false), p("y", null, false)])).toEqual([]);
  });
});

describe("readNumber", () => {
  it("reads finite numbers only", () => {
    expect(readNumber({ a: 0.5 }, "a")).toBe(0.5);
    expect(readNumber({ a: "x" }, "a")).toBeNull();
    expect(readNumber(null, "a")).toBeNull();
  });
});

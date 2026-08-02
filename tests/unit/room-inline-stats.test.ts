import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearRoomInline,
  mountRoomInline,
  type InlinePlayer,
} from "../../src/content/room/room-inline";
import type { RecentStats } from "../../src/content/room/recent-stats";

// Block structure: a .rs container with a top border, a large total-matches cell
// on the left, a vertical divider, and on the right a caption plus a grid of
// seven cells. Missing values render as a dash in their own cell, so the grid has
// the same shape for every player.
const STATS: RecentStats = {
  matchesTotal: 4848,
  sample: 30,
  winrate: 53,
  kills: 19,
  kd: 1.29,
  kr: 0.88,
  adr: 94,
  rws: 12.1,
  rating: 1.21,
};

function player(partial: Partial<InlinePlayer>): InlinePlayer {
  return {
    player_id: "p1",
    nickname: "tihonravov",
    faction: "faction1",
    scout: { agg: null, hasData: false },
    ...partial,
  };
}

function mountOne(p: InlinePlayer): HTMLElement {
  const row = document.createElement("div");
  row.innerHTML = `<span class="Nickname__Name-x">${p.nickname}</span>`;
  document.body.appendChild(row);
  const n = mountRoomInline([p], {
    getRow: () => row,
    onDetails: vi.fn(),
  });
  expect(n).toBe(1);
  return row;
}

function statsShadow(row: HTMLElement): ShadowRoot | null {
  return row.querySelector("[data-prefire-inline-stats]")?.shadowRoot ?? null;
}

afterEach(() => {
  clearRoomInline();
  document.body.innerHTML = "";
});

describe("stats block", () => {
  it("mounts a SEPARATE host as the LAST element of the roster card", () => {
    const row = mountOne(player({ stats: STATS }));
    const host = row.querySelector<HTMLElement>("[data-prefire-inline-stats]")!;
    expect(host).not.toBeNull();
    expect(row.lastElementChild).toBe(host);
    expect(row.querySelector("[data-prefire-inline]")).not.toBeNull();
  });

  it("renders the structure: total matches on the left, divider, header, grid of 7", () => {
    const shadow = statsShadow(mountOne(player({ stats: STATS })))!;
    const block = shadow.querySelector(".rs")!;
    expect(block.querySelector(".rs-row")).not.toBeNull();
    expect(block.querySelector(".rs-divider")).not.toBeNull();
    expect(block.querySelector(".rs-header")!.textContent).toBe("Последние 30 матчей");

    const matchesCell = block.querySelector(".rs-matches .rs-cell")!;
    expect(matchesCell.querySelector(".rs-value")!.textContent).toBe("4,848");
    expect(matchesCell.querySelector(".rs-label")!.textContent).toBe("Matches");

    const gridValues = Array.from(
      block.querySelectorAll(".rs-grid .rs-cell .rs-value"),
    ).map((e) => e.textContent);
    expect(gridValues).toEqual(["53%", "19", "1.29", "0.88", "94", "12.1", "1.21"]);
    const gridLabels = Array.from(
      block.querySelectorAll(".rs-grid .rs-cell .rs-label"),
    ).map((e) => e.textContent);
    expect(gridLabels).toEqual(["Win rate", "Kills", "K/D", "K/R", "ADR", "RWS", "Rating"]);
  });

  it("colours: white by default, rs-good greens, rs-bad reds, rs-best a gold gradient", () => {
    const shadow = statsShadow(mountOne(player({ stats: STATS })))!;
    const classes = Array.from(
      shadow.querySelectorAll(".rs-grid .rs-value"),
    ).map((e) => e.className);
    // 53% plain, 19 good, 1.29 good, 0.88 good, 94 good, 12.1 best, 1.21 best.
    expect(classes).toEqual([
      "rs-value",
      "rs-value rs-good",
      "rs-value rs-good",
      "rs-value rs-good",
      "rs-value rs-good",
      "rs-value rs-best",
      "rs-value rs-best",
    ]);
  });

  it("weak numbers go rs-bad (23% winrate, 7.8 RWS)", () => {
    const weak: RecentStats = { ...STATS, winrate: 23, rws: 7.8, kd: 0.83 };
    const shadow = statsShadow(mountOne(player({ stats: weak })))!;
    const byLabel = new Map(
      Array.from(shadow.querySelectorAll(".rs-grid .rs-cell")).map((c) => [
        c.querySelector(".rs-label")!.textContent,
        c.querySelector(".rs-value")!.className,
      ]),
    );
    expect(byLabel.get("Win rate")).toBe("rs-value rs-bad");
    expect(byLabel.get("RWS")).toBe("rs-value rs-bad");
    expect(byLabel.get("K/D")).toBe("rs-value rs-bad");
  });

  it("missing values render as a DASH in their own cell — the grid keeps its shape", () => {
    const partial: RecentStats = { ...STATS, matchesTotal: null, rws: null, rating: null };
    const shadow = statsShadow(mountOne(player({ stats: partial })))!;
    expect(shadow.querySelectorAll(".rs-grid .rs-cell")).toHaveLength(7);
    const byLabel = new Map(
      Array.from(shadow.querySelectorAll(".rs-cell")).map((c) => [
        c.querySelector(".rs-label")!.textContent,
        c.querySelector(".rs-value")!.textContent,
      ]),
    );
    expect(byLabel.get("RWS")).toBe("-");
    expect(byLabel.get("Rating")).toBe("-");
    expect(byLabel.get("Matches")).toBe("-");
  });

  it("no stats field → no stats host, scout strip unchanged", () => {
    const row = mountOne(player({}));
    expect(row.querySelector("[data-prefire-inline-stats]")).toBeNull();
    expect(row.querySelector("[data-prefire-inline]")).not.toBeNull();
  });

  it("statsPending renders the SAME block with dashes, so the space is claimed at once", () => {
    const row = mountOne(player({ statsPending: true }));
    const shadow = statsShadow(row)!;
    const block = shadow.querySelector(".rs")!;
    // Loading state is the same markup, only muted, no layout jump later.
    expect(block.classList.contains("rs-loading")).toBe(true);
    expect(shadow.querySelector(".rs-header")!.textContent).toBe("Последние 30 матчей");
    expect(shadow.querySelectorAll(".rs-grid .rs-cell")).toHaveLength(7);
    const values = Array.from(shadow.querySelectorAll(".rs-value")).map((e) => e.textContent);
    expect(values).toEqual(["-", "-", "-", "-", "-", "-", "-", "-"]);
    const labels = Array.from(shadow.querySelectorAll(".rs-label")).map((e) => e.textContent);
    expect(labels).toEqual([
      "Matches",
      "Win rate",
      "Kills",
      "K/D",
      "K/R",
      "ADR",
      "RWS",
      "Rating",
    ]);
  });

  it("real stats win over the pending flag (data replaces the placeholder)", () => {
    const shadow = statsShadow(mountOne(player({ stats: STATS, statsPending: true })))!;
    expect(shadow.querySelector(".rs")!.classList.contains("rs-loading")).toBe(false);
    expect(shadow.querySelector(".rs-matches .rs-value")!.textContent).toBe("4,848");
  });
});

describe("have-we-met no longer lives in the strip", () => {
  // The feature moved onto the player's card as a BADGE (have-we-met-ui.ts), so
  // neither the strip nor the chip's stats block contains it.
  it("neither the strip nor the stats block renders a met chip", () => {
    const row = mountOne(player({ stats: STATS }));
    expect(
      row.querySelector("[data-prefire-inline]")!.shadowRoot!.querySelector(".met"),
    ).toBeNull();
    expect(statsShadow(row)!.querySelector(".met")).toBeNull();
  });
});

import { afterEach, describe, expect, it } from "vitest";

import { levelForElo, teamEloSummary } from "../../src/content/room/team-aggregate";
import {
  applyTeamEloBadges,
  clearTeamEloBadges,
  TEAM_ELO_ATTR,
  type TeamEloApplyOptions,
  type TeamEloSummaryLike,
} from "../../src/content/room/team-elo-badge";

afterEach(() => {
  clearTeamEloBadges();
  document.body.innerHTML = "";
});

describe("teamEloSummary", () => {
  it("sums and averages the known values", () => {
    const s = teamEloSummary([2357, 1856, 2525, 1900, 2001])!;
    expect(s.avg).toBe(2128);
    expect(s.known).toBe(5);
  });

  it("ignores unknown/garbage entries instead of counting them as zeros", () => {
    const s = teamEloSummary([2000, null, undefined, Number.NaN, 0, 1000])!;
    expect(s.avg).toBe(1500);
    expect(s.known).toBe(2);
  });

  it("null when nothing is known — the badge must stay hidden", () => {
    expect(teamEloSummary([null, undefined])).toBeNull();
    expect(teamEloSummary([])).toBeNull();
  });
});

describe("levelForElo — the badge level from the AVERAGE ELO", () => {
  it("maps the official FACEIT thresholds", () => {
    // Reported from production: 2,137 average ELO rendered as level 9, from the
    // average of level NUMBERS. From the ELO itself it is level 10.
    expect(levelForElo(2137)).toBe(10);
    expect(levelForElo(2001)).toBe(10);
    expect(levelForElo(2000)).toBe(9);
    expect(levelForElo(1751)).toBe(9);
    expect(levelForElo(1718)).toBe(8);
    expect(levelForElo(501)).toBe(2);
    expect(levelForElo(500)).toBe(1);
    expect(levelForElo(1)).toBe(1);
  });
});

describe("applyTeamEloBadges — symmetric average-ELO pills in the header", () => {
  const S1: TeamEloSummaryLike = { avg: 2128, known: 5, size: 5 };
  const S2: TeamEloSummaryLike = { avg: 1537, known: 4, size: 5 };

  /** The room header: one container holding both team names. */
  function buildHeader(): { header: HTMLElement; name1: HTMLElement; name2: HTMLElement } {
    const header = document.createElement("div");
    const left = document.createElement("div");
    const name1 = document.createElement("h2");
    name1.textContent = "team_quiet_harbor";
    left.appendChild(name1);
    const right = document.createElement("div");
    const name2 = document.createElement("h2");
    name2.textContent = "team_akary";
    right.appendChild(name2);
    header.append(left, right);
    document.body.appendChild(header);
    return { header, name1, name2 };
  }

  function opts(partial: Partial<TeamEloApplyOptions>): TeamEloApplyOptions {
    return {
      summaries: { faction1: S1, faction2: S2 },
      resolveNames: () => ({ name1: null, name2: null }),
      ...partial,
    };
  }

  it("symmetric mode: both badges absolute at the header's left/right edges", () => {
    const { header, name1, name2 } = buildHeader();
    const mounted = applyTeamEloBadges(opts({ resolveNames: () => ({ name1, name2 }) }));
    expect(mounted).toBe(2);

    const b1 = document.querySelector<HTMLElement>(`[${TEAM_ELO_ATTR}="faction1"]`)!;
    const b2 = document.querySelector<HTMLElement>(`[${TEAM_ELO_ATTR}="faction2"]`)!;
    // Both badges are in the SHARED name container (symmetry), not in opposite
    // corners.
    expect(b1.parentElement).toBe(header);
    expect(b2.parentElement).toBe(header);
    expect(header.style.position).toBe("relative");
    expect(b1.style.position).toBe("absolute");
    expect(b1.style.left).toBe("16px");
    expect(b1.style.right).toBe("");
    expect(b2.style.right).toBe("16px");
    expect(b2.style.left).toBe("");
    // Vertically centred in the header.
    expect(b1.style.top).toBe("50%");
    expect(b2.style.top).toBe("50%");
  });

  it("renders the reference pill: level ring from AVG elo + label + value (no sum)", () => {
    const { name1, name2 } = buildHeader();
    applyTeamEloBadges(opts({ resolveNames: () => ({ name1, name2 }) }));
    const shadow = document.querySelector(`[${TEAM_ELO_ATTR}="faction1"]`)!.shadowRoot!;
    expect(shadow.querySelector(".l")!.textContent).toBe("Avg Elo");
    expect(shadow.querySelector(".v")!.textContent).toBe("2,128");
    // The level ring comes FROM the average ELO (2128 → 10), not from the
    // average of levels.
    expect(shadow.querySelector(".lvl-ring .lvl-ring__n")!.textContent).toBe("10");
    expect(shadow.querySelectorAll(".v")).toHaveLength(1);
    const shadow2 = document.querySelector(`[${TEAM_ELO_ATTR}="faction2"]`)!.shadowRoot!;
    expect(shadow2.querySelector(".v")!.textContent).toBe("1,537");
  });

  it("is idempotent while badges stay connected, remounts a dropped badge", () => {
    const { name1, name2 } = buildHeader();
    const o = opts({ resolveNames: () => ({ name1, name2 }) });
    expect(applyTeamEloBadges(o)).toBe(2);
    expect(applyTeamEloBadges(o)).toBe(0); // both connected, no duplicates
    document.querySelector(`[${TEAM_ELO_ATTR}="faction2"]`)!.remove(); // re-render drop
    expect(applyTeamEloBadges(o)).toBe(1);
    expect(document.querySelectorAll(`[${TEAM_ELO_ATTR}]`)).toHaveLength(2);
  });

  it("no symmetric container when the names only meet at <body> — falls back to rows", () => {
    // Names in UNRELATED blocks directly under body: the common ancestor is
    // body, symmetry against it is meaningless, so the badges go above the
    // rosters.
    const name1 = document.createElement("h2");
    name1.textContent = "a";
    const name2 = document.createElement("h2");
    name2.textContent = "b";
    document.body.append(name1, name2);
    const row1 = document.createElement("div");
    const row2 = document.createElement("div");
    const rows = document.createElement("div");
    rows.append(row1, row2);
    document.body.appendChild(rows);

    const mounted = applyTeamEloBadges(
      opts({
        resolveNames: () => ({ name1, name2 }),
        fallbackRow: (f) => (f === "faction1" ? row1 : row2),
      }),
    );
    expect(mounted).toBe(2);
    const b1 = document.querySelector<HTMLElement>(`[${TEAM_ELO_ATTR}="faction1"]`)!;
    expect(b1.nextElementSibling).toBe(row1); // as a block ABOVE the roster row
    expect(b1.style.position).not.toBe("absolute");
    const b2 = document.querySelector<HTMLElement>(`[${TEAM_ELO_ATTR}="faction2"]`)!;
    expect(b2.nextElementSibling).toBe(row2);
  });

  it("skips a missing summary entirely", () => {
    const { header, name1, name2 } = buildHeader();
    const mounted = applyTeamEloBadges(
      opts({
        summaries: { faction1: S1, faction2: null },
        resolveNames: () => ({ name1, name2 }),
      }),
    );
    expect(mounted).toBe(1);
    expect(document.querySelector(`[${TEAM_ELO_ATTR}="faction1"]`)).not.toBeNull();
    expect(document.querySelector(`[${TEAM_ELO_ATTR}="faction2"]`)).toBeNull();
    expect(header.contains(document.querySelector(`[${TEAM_ELO_ATTR}]`))).toBe(true);
  });

  it("never mounts into a DETACHED fallback row (parentElement intact, isConnected false)", () => {
    const container = document.createElement("div");
    const holder = document.createElement("div");
    const row = document.createElement("div");
    holder.appendChild(row);
    container.appendChild(holder);
    document.body.appendChild(container);
    container.remove(); // detached subtree; row.parentElement is still holder
    expect(row.parentElement).not.toBeNull();
    expect(row.isConnected).toBe(false);

    expect(applyTeamEloBadges(opts({ fallbackRow: () => row }))).toBe(0);
    expect(holder.querySelector(`[${TEAM_ELO_ATTR}]`)).toBeNull();
  });

  it("mounts nothing when neither names nor fallback rows resolve", () => {
    expect(applyTeamEloBadges(opts({}))).toBe(0);
    expect(document.querySelector(`[${TEAM_ELO_ATTR}]`)).toBeNull();
  });
});

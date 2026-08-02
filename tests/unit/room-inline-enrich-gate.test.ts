import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  MatchRound,
  TimeStatsMatch,
} from "../../src/content/room/faceit-internal-api";

// The "player stats in the lobby" (enrich.stats) and "have we met?"
// (enrich.encounters) toggles have to suppress not just the rendering but the
// REQUESTS THEMSELVES: the rate-limit notice explicitly advises turning some
// Prefire features off, and that advice has to reduce traffic rather than merely
// hide numbers.

const api = {
  fetchLifetimeStatsBulk: vi.fn(
    async (): Promise<Map<string, unknown> | null> => new Map(),
  ),
  fetchMatchRounds: vi.fn(async (): Promise<MatchRound[] | null> => []),
  fetchMatchV2Info: vi.fn(async () => null),
  fetchPlayerTimeStats: vi.fn(async (): Promise<TimeStatsMatch[] | null> => []),
  fetchSelfMatchHistory: vi.fn(async () => []),
  fetchSelfMatchMaps: vi.fn(async () => new Map<string, string>()),
  fetchSelfPlayerId: vi.fn(async () => "self-id"),
  isRateLimited: vi.fn(() => false),
};

vi.mock("../../src/content/room/faceit-internal-api", () => api);

const sendMessage = vi.fn();
vi.mock("../../src/shared/messaging", () => ({ sendMessage }));

const MATCH = {
  match_id: "1-room",
  faction1: { roster: [{ player_id: "p1", nickname: "One", level: 10 }] },
  faction2: { roster: [{ player_id: "p2", nickname: "Two", level: 9 }] },
};

async function mountWith(enrich: { stats: boolean; encounters: boolean }): Promise<{
  destroy(): void;
}> {
  const { mountRoomInlineLayer } = await import(
    "../../src/content/room/room-inline-layer"
  );
  const handle = mountRoomInlineLayer("1-room", {
    onDetails: vi.fn(),
    enrich,
  });
  // Phases 1-3 start through microtasks plus the chunk pauses.
  await vi.advanceTimersByTimeAsync(5000);
  return handle;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  sendMessage.mockImplementation(async (msg: { kind: string }) =>
    msg.kind === "get_match"
      ? { ok: true, data: MATCH }
      : { ok: true, data: [] },
  );
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("room-inline-layer — toggles suppress requests, not just rendering", () => {
  it("stats ON: per-player stats requests go out", async () => {
    const handle = await mountWith({ stats: true, encounters: false });
    expect(api.fetchLifetimeStatsBulk).toHaveBeenCalledTimes(1);
    expect(api.fetchMatchRounds).toHaveBeenCalledTimes(2); // one per player in the roster
    handle.destroy();
  });

  it("stats OFF with have-we-met ON: NOT ONE per-player request", async () => {
    const handle = await mountWith({ stats: false, encounters: true });
    // This was the regression: the match-rounds loop, and its five-minute
    // resume, kept running while "have we met?" was on, and the result was
    // thrown away.
    expect(api.fetchMatchRounds).not.toHaveBeenCalled();
    expect(api.fetchPlayerTimeStats).not.toHaveBeenCalled();
    expect(api.fetchLifetimeStatsBulk).not.toHaveBeenCalled();
    // "Have we met?" still works, because it is fed by its own history request.
    expect(api.fetchSelfPlayerId).toHaveBeenCalledTimes(1);
    expect(api.fetchSelfMatchHistory).toHaveBeenCalledTimes(1);
    handle.destroy();
  });

  it("both OFF: enrichment does not start at all", async () => {
    const handle = await mountWith({ stats: false, encounters: false });
    expect(api.fetchMatchRounds).not.toHaveBeenCalled();
    expect(api.fetchLifetimeStatsBulk).not.toHaveBeenCalled();
    expect(api.fetchSelfPlayerId).not.toHaveBeenCalled();
    handle.destroy();
  });
});

/** A roster card in FACEIT's markup, the kind rosterCellForPlayer finds. */
function addCard(nickname: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "ListContentPlayer__Holder-sc-x";
  row.innerHTML = `<span class="Nickname__Name-sc-x">${nickname}</span>`;
  document.body.appendChild(row);
  return row;
}

/** The card's stats row: the total-matches cell plus the seven grid cells. */
function statValues(card: HTMLElement): string[] {
  const shadow = card.querySelector("[data-prefire-inline-stats]")?.shadowRoot;
  return [...(shadow?.querySelectorAll(".rs-value") ?? [])].map(
    (e) => e.textContent ?? "",
  );
}

describe("room-inline-layer — a player with no history reaches a TERMINAL state", () => {
  it("an empty response clears the pulsing placeholder instead of leaving it forever", async () => {
    const one = addCard("One");
    const two = addCard("Two");

    // A new account with no 5v5 played: the endpoints answer 200 with an EMPTY
    // list rather than an error, and the bulk lifetime call does not know the
    // player at all.
    api.fetchMatchRounds.mockResolvedValue([]);
    api.fetchLifetimeStatsBulk.mockResolvedValue(new Map());

    const handle = await mountWith({ stats: true, encounters: false });

    for (const card of [one, two]) {
      const host = card.querySelector("[data-prefire-inline-stats]");
      const block = host?.shadowRoot?.querySelector(".rs");
      // Either the block is absent entirely, or it is not in a loading state.
      expect(
        block?.classList.contains("rs-loading") ?? false,
        "the card was left as a pulsing placeholder",
      ).toBe(false);
    }
    handle.destroy();
  });
});

describe("room-inline-layer — an empty FACEIT answer is not passed off as \"no data\"", () => {
  // This is exactly what broke a live lobby: for a player with 3046 matches
  // played, match-rounds returned 200 with an EMPTY list. An empty array is
  // truthy, so the row quietly went terminal: the fallback never fired, resume
  // never picked the player up, and the whole row stood in dashes while a live
  // lifetime count sat right there on the same card.
  const LIFETIME = new Map([
    ["p1", { matches: 3046, winrate: 51, kills: 18, kd: 1.13 }],
    ["p2", { matches: 1701, winrate: 63, kills: 18, kd: 1.38 }],
  ]);

  it("an empty history alongside played matches goes to the fallback and stays queued for resume", async () => {
    const one = addCard("One");
    api.fetchLifetimeStatsBulk.mockResolvedValue(LIFETIME);
    api.fetchMatchRounds.mockResolvedValue([]);
    api.fetchPlayerTimeStats.mockResolvedValue([
      { win: true, kills: 19, kd: 1.29, kr: 0.87, adr: 95.2, map: "de_mirage" },
    ]);

    const handle = await mountWith({ stats: true, encounters: false });

    // The fallback has to fire: that service has its own limit and it answered.
    expect(api.fetchPlayerTimeStats).toHaveBeenCalledTimes(2);
    // RWS and rating live only in match-rounds, so they stay as dashes.
    expect(statValues(one)).toEqual([
      "3,046",
      "100%",
      "19",
      "1.29",
      "0.87",
      "95",
      "-",
      "-",
    ]);
    // And the player stays in the queue: match-rounds is asked again rather
    // than treated as having answered for good.
    expect(api.fetchMatchRounds.mock.calls.length).toBeGreaterThan(2);
    handle.destroy();
  });

  it("a new account (bulk answered, knows of no matches) counts as having answered", async () => {
    addCard("One");
    api.fetchLifetimeStatsBulk.mockResolvedValue(new Map());
    api.fetchMatchRounds.mockResolvedValue([]);
    api.fetchPlayerTimeStats.mockResolvedValue([]);

    const handle = await mountWith({ stats: true, encounters: false });

    // The emptiness is CORROBORATED: the bulk call is reachable and knows of no
    // matches for this player. Trust it and stop asking, so exactly the two
    // calls of the first pass.
    expect(api.fetchMatchRounds).toHaveBeenCalledTimes(2);
    expect(api.fetchPlayerTimeStats).not.toHaveBeenCalled();
    handle.destroy();
  });

  it("a silent bulk call does not corroborate emptiness: that is two unknowns, not an answer", async () => {
    addCard("One");
    // The stats service hit its own limit (429), so the bulk call returns null.
    // That used to be indistinguishable from a new account, and an empty
    // match-rounds alongside it nailed the row into dashes without a single
    // retry.
    api.fetchLifetimeStatsBulk.mockResolvedValue(null);
    api.fetchMatchRounds.mockResolvedValue([]);
    api.fetchPlayerTimeStats.mockResolvedValue([]);

    const handle = await mountWith({ stats: true, encounters: false });

    // Both sources are asked again rather than declared answered. In production
    // the cache holds the rate down: an empty answer lives in it for a minute.
    expect(api.fetchPlayerTimeStats.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(api.fetchMatchRounds.mock.calls.length).toBeGreaterThan(2);
    handle.destroy();
  });
});

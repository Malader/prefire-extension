import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __clearInternalApiCache,
  fetchLifetimeStats,
  fetchLifetimeStatsBulk,
  fetchMatchRounds,
  fetchMatchTeamElo,
  fetchMatchV2Info,
  fetchSelfPlayerId,
  fetchUserCountry,
  isRateLimited,
} from "../../src/content/room/faceit-internal-api";

const ROUND = {
  match_id: "1-abc",
  match_round_number: 1,
  win: true,
  kills: 19,
  deaths: 16,
  damage: 2063,
  rounds_played: 24,
  rws: 11.87,
  faceit_rating: 1.31,
};

let fetchMock: ReturnType<typeof vi.fn>;

function jsonResponse(body: unknown, ok = true, status?: number): Response {
  return {
    ok,
    status: status ?? (ok ? 200 : 503),
    headers: { get: () => null },
    json: async () => body,
  } as unknown as Response;
}

function rateLimited(retryAfterSeconds?: number): Response {
  return {
    ok: false,
    status: 429,
    headers: { get: (h: string) => (h === "Retry-After" && retryAfterSeconds ? String(retryAfterSeconds) : null) },
    json: async () => ({}),
  } as unknown as Response;
}

beforeEach(() => {
  __clearInternalApiCache();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchMatchRounds", () => {
  it("parses a bare array and normalizes the fields", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([ROUND]));
    const rounds = await fetchMatchRounds("p1", 30);
    expect(rounds).toEqual([
      {
        matchId: "1-abc",
        roundNumber: 1,
        win: true,
        kills: 19,
        deaths: 16,
        damage: 2063,
        roundsPlayed: 24,
        kd: 19 / 16,
        kr: 19 / 24,
        rws: 11.87,
        rating: 1.31,
        // The map from the same response feeds the map predictor, with no
        // separate request.
        map: null,
      },
    ]);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain("/api/statistics/v1/cs2/players/p1/match-rounds");
    expect(url).toContain("limit=30");
    // The server answers 403 to any mode parameter in the query, so there must
    // not be one.
    expect(url).not.toMatch(/game_?mode/i);
  });

  it("keeps the match map so the predictor needs no extra request", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([{ ...ROUND, map: "de_nuke" }]));
    expect((await fetchMatchRounds("pMap", 30))![0].map).toBe("de_nuke");
  });

  it("filters non-5v5 modes CLIENT-side (wingman rounds dropped)", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse([
        { ...ROUND, match_id: "a", game_mode: "5v5" },
        { ...ROUND, match_id: "b", game_mode: "wingman" },
        { ...ROUND, match_id: "c" }, // no field, keep
      ]),
    );
    const rounds = await fetchMatchRounds("pm", 30);
    expect(rounds!.map((r) => r.matchId)).toEqual(["a", "c"]);
  });

  it("unwraps the payload.cs2.match_rounds envelope and drops malformed items", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        payload: { cs2: { match_rounds: [ROUND, { junk: true }, null] } },
      }),
    );
    const rounds = await fetchMatchRounds("p2", 30);
    expect(rounds).toHaveLength(1);
  });

  it("win parses tri-state: '1'/'0' strings are decisive, garbage is null", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse([
        { ...ROUND, match_id: "w1", win: "1" },
        { ...ROUND, match_id: "w0", win: "0" },
        { ...ROUND, match_id: "wx", win: "maybe" },
      ]),
    );
    const rounds = await fetchMatchRounds("pw", 30);
    expect(rounds!.map((r) => r.win)).toEqual([true, false, null]);
  });

  it("missing rws / faceit_rating become null (old matches)", async () => {
    const old = { ...ROUND, rws: undefined, faceit_rating: undefined };
    fetchMock.mockResolvedValueOnce(jsonResponse([old]));
    const rounds = await fetchMatchRounds("p3", 30);
    expect(rounds![0].rws).toBeNull();
    expect(rounds![0].rating).toBeNull();
  });

  it("a TRANSIENT failure (5xx) is retried and the retry result wins", async () => {
    vi.useFakeTimers();
    try {
      fetchMock
        .mockResolvedValueOnce(jsonResponse({}, false, 503)) // first attempt: 5xx
        .mockResolvedValueOnce(jsonResponse([ROUND])); // retry succeeds
      const info = vi.spyOn(console, "info").mockImplementation(() => {});
      const promise = fetchMatchRounds("p4", 30);
      await vi.advanceTimersByTimeAsync(10_000); // burn through the backoff
      expect(await promise).toHaveLength(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      info.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("resolves to null only after the whole retry schedule fails", async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockRejectedValue(new Error("offline"));
      const info = vi.spyOn(console, "info").mockImplementation(() => {});
      const promise = fetchMatchRounds("p5", 30);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(await promise).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(3); // attempt + 2 retries
      info.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("429 is NEVER retried and trips the cooldown for ITS endpoint family only", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(rateLimited(13));
    expect(await fetchMatchRounds("p429", 30)).toBeNull();
    // Exactly ONE attempt: finishing off the user's already exhausted session
    // budget is not allowed.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(isRateLimited("match-rounds")).toBe(true);
    // While the cooldown is active, not a single match-rounds request goes out,
    // not even for other players.
    expect(await fetchMatchRounds("other-player", 30)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // But OTHER families stay alive: FACEIT's limits are separate, and it is
    // the bulk lifetime call that draws the provisional rows while rounds rests.
    expect(isRateLimited("stats")).toBe(false);
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ lifetime: { m1: "10", k6: "50", k1: "10", k5: "1" } }),
    );
    expect((await fetchLifetimeStats("other-player"))?.matches).toBe(10);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    info.mockRestore();
  });

  it("cache hits are served even while the family stands down", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(jsonResponse([ROUND]));
    expect(await fetchMatchRounds("cached-player", 30)).toHaveLength(1);
    fetchMock.mockResolvedValueOnce(rateLimited(13));
    await fetchMatchRounds("victim", 30); // the cooldown kicks in
    expect(isRateLimited("match-rounds")).toBe(true);
    // A player already in the cache (from a past lobby) must still render.
    expect(await fetchMatchRounds("cached-player", 30)).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2); // the network was not touched
    info.mockRestore();
  });

  it("a definitive 4xx (403 WAF) gets exactly one attempt and no cooldown", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    fetchMock.mockResolvedValue(jsonResponse({}, false, 403));
    expect(await fetchMatchRounds("p403", 30)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(isRateLimited()).toBe(false);
    info.mockRestore();
  });

  it("caches per player+limit — the second call does not refetch", async () => {
    fetchMock.mockResolvedValue(jsonResponse([ROUND]));
    await fetchMatchRounds("p6", 30);
    await fetchMatchRounds("p6", 30);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("an EMPTY answer is cached for a minute, a real history for half an hour", async () => {
    vi.useFakeTimers();
    try {
      // When FACEIT's own statistics service fails it answers 200 with an empty
      // list rather than an error. Filed on the normal shelf, that answer kept
      // a player's row as dashes for the whole lobby, even though a second
      // later the endpoint was serving all thirty matches again.
      fetchMock.mockResolvedValueOnce(jsonResponse([]));
      expect(await fetchMatchRounds("pEmpty", 30)).toEqual([]);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(await fetchMatchRounds("pEmpty", 30)).toEqual([]);
      expect(fetchMock).toHaveBeenCalledTimes(1); // within the minute: from cache

      await vi.advanceTimersByTimeAsync(31_000);
      fetchMock.mockResolvedValueOnce(jsonResponse([ROUND]));
      expect(await fetchMatchRounds("pEmpty", 30)).toHaveLength(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);

      // A non-empty answer keeps the long TTL: half an hour of cache is what
      // protects the session budget shared with FACEIT while moving between
      // lobbies.
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(await fetchMatchRounds("pEmpty", 30)).toHaveLength(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("fetchPlayerTimeStats — source of win rate, kills, K/D, K/R and ADR", () => {
  it("maps the i/c keys exactly as the reference does (ADR = c10)", async () => {
    const { fetchPlayerTimeStats } = await import(
      "../../src/content/room/faceit-internal-api"
    );
    fetchMock.mockResolvedValueOnce(
      jsonResponse([
        { i10: "1", i6: "19", c2: "1.29", c3: "0.87", c10: "95.2", i1: "de_mirage" },
        { i10: "0", i6: "10", c2: "0.7", c3: "0.5", c10: "60" },
        { junk: true },
      ]),
    );
    const items = await fetchPlayerTimeStats("pt", 30);
    expect(items).toEqual([
      { win: true, kills: 19, kd: 1.29, kr: 0.87, adr: 95.2, map: "de_mirage" },
      { win: false, kills: 10, kd: 0.7, kr: 0.5, adr: 60, map: null },
    ]);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain("/api/stats/v1/stats/time/users/pt/games/cs2");
    expect(url).toContain("game_mode=5v5");
  });
});

describe("fetchLifetimeStats", () => {
  it("reads matches/winrate/kills/kd from the lifetime block (string numbers included)", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ lifetime: { m1: "1562", k6: "53", k1: "15.4", k5: "1.02" } }),
    );
    expect(await fetchLifetimeStats("p1")).toEqual({
      matches: 1562,
      winrate: 53,
      kills: 15,
      kd: 1.02,
    });
  });

  it("null when the payload has no lifetime block", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ nope: true }));
    expect(await fetchLifetimeStats("p2")).toBeNull();
  });
});

describe("fetchLifetimeStatsBulk — one request for the whole roster", () => {
  const BULK = {
    payload: [
      { _id: { playerId: "pA" }, m1: "1562", k6: 53, k1: 15, k5: 1.02 },
      { _id: { playerId: "pB" }, m1: 813, k6: "60", k1: "14.2", k5: "0.97" },
      { junk: true },
    ],
  };

  it("collapses the roster into ONE request and maps stats by player id", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(BULK));
    const map = await fetchLifetimeStatsBulk("1-match", ["pA", "pB", "pMissing"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain("/api/stats/v1/stats/users/lifetime?");
    expect(url).toContain("match_id=1-match");
    expect(url).toContain("player_ids=pA");
    expect(url).toContain("player_ids=pB");
    expect(map!.get("pA")).toEqual({ matches: 1562, winrate: 53, kills: 15, kd: 1.02 });
    expect(map!.get("pB")).toEqual({ matches: 813, winrate: 60, kills: 14, kd: 0.97 });
    expect(map!.get("pMissing")).toBeNull();
  });

  it("seeds the per-player cache: a later single fetch does not refetch", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(BULK));
    await fetchLifetimeStatsBulk("1-match", ["pA", "pB"]);
    expect((await fetchLifetimeStats("pA"))?.matches).toBe(1562);
    expect(fetchMock).toHaveBeenCalledTimes(1); // bulk only, no second request
  });

  it("null on a failed bulk (callers keep the dash, no per-player storm)", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(jsonResponse({}, false, 403));
    expect(await fetchLifetimeStatsBulk("1-match", ["pA"])).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    info.mockRestore();
  });
});

describe("persistent cache — a reload does not start a new wave of requests", () => {
  interface StoredBlob {
    entries?: Record<string, { at: number; value: unknown }>;
    rateLimitedUntil?: number;
  }
  let store: Record<string, StoredBlob>;

  function mockChromeStorage(): void {
    store = {};
    (globalThis as unknown as { chrome: unknown }).chrome = {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: store[key] })),
          set: vi.fn(async (obj: Record<string, StoredBlob>) => {
            Object.assign(store, obj);
          }),
        },
      },
    };
  }

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("persists responses and serves them after a 'reload' with ZERO fetches", async () => {
    vi.useFakeTimers();
    try {
      mockChromeStorage();
      fetchMock.mockResolvedValueOnce(jsonResponse([ROUND]));
      await fetchMatchRounds("pP", 30);
      await vi.advanceTimersByTimeAsync(1000); // let the debounced persist run
      expect(Object.keys(store)).toContain("prefire.statsCache.v1");

      // "Page reload": module scope dies, the store remains.
      __clearInternalApiCache();
      const rounds = await fetchMatchRounds("pP", 30);
      expect(rounds).toHaveLength(1);
      expect(fetchMock).toHaveBeenCalledTimes(1); // only the original request
    } finally {
      vi.useRealTimers();
    }
  });

  it("an EMPTY answer, though, does not survive a reload for more than a minute", async () => {
    vi.useFakeTimers();
    try {
      mockChromeStorage();
      fetchMock.mockResolvedValueOnce(jsonResponse([]));
      await fetchMatchRounds("pE", 30);
      await vi.advanceTimersByTimeAsync(1000); // let the debounced persist run

      // Persistence is exactly what made a FACEIT failure unkillable: a page
      // refresh lifted the same emptiness out of the store and sent no request
      // at all.
      __clearInternalApiCache();
      await vi.advanceTimersByTimeAsync(60_000);
      fetchMock.mockResolvedValueOnce(jsonResponse([ROUND]));
      expect(await fetchMatchRounds("pE", 30)).toHaveLength(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("the 429 cooldown survives a page reload too", async () => {
    vi.useFakeTimers();
    try {
      mockChromeStorage();
      const info = vi.spyOn(console, "info").mockImplementation(() => {});
      fetchMock.mockResolvedValue(rateLimited(60));
      await fetchMatchRounds("pR", 30);
      expect(isRateLimited()).toBe(true);
      await vi.advanceTimersByTimeAsync(1000); // persist the cooldown

      __clearInternalApiCache(); // «reload»
      expect(isRateLimited()).toBe(false); // memory is clean...
      expect(await fetchMatchRounds("pR2", 30)).toBeNull(); // ...but the store brought the cooldown back
      expect(isRateLimited()).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1); // a fresh page does NOT run into the limit
      info.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("the signed-in player id does NOT survive a reload, so an account switch is noticed", async () => {
    vi.useFakeTimers();
    try {
      mockChromeStorage();
      fetchMock.mockResolvedValueOnce(jsonResponse({ payload: { id: "account-one" } }));
      expect(await fetchSelfPlayerId()).toBe("account-one");
      await vi.advanceTimersByTimeAsync(1000);

      // The user signed out, signed in under another account, and reloaded.
      __clearInternalApiCache();
      fetchMock.mockResolvedValueOnce(jsonResponse({ payload: { id: "account-two" } }));
      expect(await fetchSelfPlayerId()).toBe("account-two");
      // The "self" key is not in the store: otherwise "have we met?" would keep
      // answering from the PREVIOUS account's history for another day.
      const blob = store["prefire.statsCache.v1"] as { entries?: Record<string, unknown> };
      expect(Object.keys(blob?.entries ?? {})).not.toContain("self");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("deduplication of concurrent requests, and the match/v2 family", () => {
  it("two calls for one key in the same tick make ONE request", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([ROUND]));
    // This is exactly what entering a room looks like: the average-ELO badges
    // (room/index.ts) and the display names (room-inline-layer.ts) ask for
    // match/v2 synchronously, one after the other.
    const [a, b] = await Promise.all([
      fetchMatchRounds("dedup", 30),
      fetchMatchRounds("dedup", 30),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toHaveLength(1);
    expect(b).toBe(a); // both callers got the same result
  });

  it("entering a room costs ONE match/v2 request, not two", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        payload: {
          teams: {
            faction1: { name: "a", roster: [{ id: "x", nickname: "X", elo: 2000 }] },
            faction2: { name: "b", roster: [{ id: "y", nickname: "Y", elo: 1000 }] },
          },
        },
      }),
    );
    const [elo, info] = await Promise.all([
      fetchMatchTeamElo("1-parallel"),
      fetchMatchV2Info("1-parallel"),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(elo?.faction1?.avg).toBe(2000);
    expect(info?.nicknames).toMatchObject({ x: "X", y: "Y" });
  });

  it("match/v2 has its own rate-limit family, not shared with stats", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    // A 429 from the bulk lifetime call takes down ONLY the stats family.
    fetchMock.mockResolvedValueOnce(rateLimited(60));
    expect(await fetchLifetimeStatsBulk("1-m", ["p1"])).toBeNull();
    expect(isRateLimited("stats")).toBe(true);
    expect(isRateLimited("match")).toBe(false);

    // ...while match/v2 keeps working: without this the lobby was left with no
    // average-ELO badges and no display names, leaving players who anonymise
    // their nickname with no strip at all.
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        payload: {
          teams: {
            faction1: { name: "a", roster: [{ id: "x", nickname: "X", elo: 1800 }] },
            faction2: { name: "b", roster: [] },
          },
        },
      }),
    );
    expect((await fetchMatchV2Info("1-m"))?.elo?.faction1?.avg).toBe(1800);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    info.mockRestore();
  });

  it("and the other way round: a 429 from match/v2 does not silence bulk lifetime", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(rateLimited(60));
    expect(await fetchMatchV2Info("1-n")).toBeNull();
    expect(isRateLimited("match")).toBe(true);
    expect(isRateLimited("stats")).toBe(false);

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ payload: [{ _id: { playerId: "p1" }, m1: "500" }] }),
    );
    const bulk = await fetchLifetimeStatsBulk("1-n", ["p1"]);
    expect(bulk?.get("p1")?.matches).toBe(500);
    info.mockRestore();
  });
});

describe("fetchSelfPlayerId", () => {
  it("reads payload.id with credentials included", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ payload: { id: "self-guid" } }));
    expect(await fetchSelfPlayerId()).toBe("self-guid");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: "include" });
  });

  it("null when logged out (no id in the session payload)", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(jsonResponse({ payload: {} }));
    expect(await fetchSelfPlayerId()).toBeNull();
    info.mockRestore();
  });
});

describe("fetchMatchV2Info — team ELO plus displayed nicknames in one request", () => {
  const MATCH_V2 = {
    payload: {
      teams: {
        faction1: {
          name: "team_alpha",
          roster: [
            { id: "a1", nickname: "AlphaOne", elo: 2000 },
            { id: "a2", nickname: "AlphaTwo", elo: 2100 },
            { id: "a3", nickname: "NoElo" }, // ELO unknown, and not counted as zero
          ],
        },
        faction2: {
          name: "team_beta",
          // For a player who anonymises their nickname this is the PSEUDONYM,
          // the same one that appears in the DOM.
          roster: [{ id: "b1", nickname: "Voltaris", elo: 1500 }],
        },
      },
    },
  };

  it("parses per-faction averages and the player_id → display-nickname map", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(MATCH_V2));
    const info = (await fetchMatchV2Info("1-match"))!;
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/match/v2/match/1-match");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: "include" });
    expect(info.elo).toEqual({
      faction1: { name: "team_alpha", avg: 2050, known: 2, size: 3 },
      faction2: { name: "team_beta", avg: 1500, known: 1, size: 1 },
    });
    expect(info.nicknames).toEqual({
      a1: "AlphaOne",
      a2: "AlphaTwo",
      a3: "NoElo",
      b1: "Voltaris",
    });
  });

  it("is cached: the second call (and the fetchMatchTeamElo wrapper) reuse it", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(MATCH_V2));
    await fetchMatchV2Info("1-match");
    await fetchMatchV2Info("1-match");
    const elo = await fetchMatchTeamElo("1-match");
    expect(elo?.faction1?.avg).toBe(2050);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("null on a payload without teams", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ payload: {} }));
    expect(await fetchMatchV2Info("1-x")).toBeNull();
  });
});

describe("fetchUserCountry — the country behind the region flag", () => {
  it("reads payload.country lowercased, with credentials", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ payload: { country: "RU" } }));
    expect(await fetchUserCountry("p1")).toBe("ru");
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/users/v1/users/p1");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: "include" });
  });

  it("a hidden region is cached as an empty string, so a second mount makes no request", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ payload: {} }));
    expect(await fetchUserCountry("p2")).toBe("");
    expect(await fetchUserCountry("p2")).toBe("");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

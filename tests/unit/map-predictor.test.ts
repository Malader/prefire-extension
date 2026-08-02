import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MatchRound } from "../../src/content/room/faceit-internal-api";

// The module's network is mocked: data arrives from fetchMatchV2Info (rosters
// and the map pool) and fetchPlayerTimeStats (a player's recent matches with a
// map field).
const fetchMatchV2Info = vi.fn();
const fetchMatchRounds = vi.fn();
const isRateLimited = vi.fn(() => false);
vi.mock("../../src/content/room/faceit-internal-api", () => ({
  fetchMatchV2Info: (...a: unknown[]) => fetchMatchV2Info(...a),
  fetchMatchRounds: (...a: unknown[]) => fetchMatchRounds(...a),
  isRateLimited: () => isRateLimited(),
}));

import {
  computeMapPredictions,
  MAP_PREDICT_ATTR,
  mountMapPredictor,
  type MapPredictorHandle,
} from "../../src/content/room/map-predictor";

let roundSeq = 0;
/** A player's match round: the predictor reads THE SAME data as the stats row
 *  (match-rounds), so it costs no extra requests in a room. */
function tm(map: string, win: boolean | null, kills = 10): MatchRound {
  return {
    matchId: `m-${++roundSeq}`,
    roundNumber: 1,
    win,
    kills,
    deaths: 10,
    damage: 1000,
    roundsPlayed: 24,
    kd: 1,
    kr: 0.7,
    rws: null,
    rating: null,
    map,
  };
}

let handle: MapPredictorHandle | null = null;

beforeEach(() => {
  fetchMatchV2Info.mockReset();
  fetchMatchRounds.mockReset();
  isRateLimited.mockReturnValue(false);
});

afterEach(() => {
  handle?.destroy();
  handle = null;
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("computeMapPredictions — pooled win rate", () => {
  it("each match of each player is one sample on its own map", () => {
    const team1 = [
      [tm("de_mirage", true), tm("de_mirage", false), tm("de_nuke", true)],
      [tm("de_mirage", true)],
    ];
    const team2 = [[tm("de_mirage", false)], null];
    const p = computeMapPredictions(team1, team2, ["de_mirage", "de_nuke"]);
    // team1 mirage: 2W/3 → 66.7%; nuke: 1W/1 → 100%.
    expect(Math.round(p.de_mirage.wr1!)).toBe(67);
    expect(p.de_mirage.samples1).toBe(3);
    expect(p.de_nuke.wr1).toBe(100);
    // team2 mirage: 0W/1 → 0%; nuke: no sample → null.
    expect(p.de_mirage.wr2).toBe(0);
    expect(p.de_nuke.wr2).toBeNull();
    expect(p.de_nuke.samples2).toBe(0);
  });

  it("an unknown outcome, and other maps, stay out of the sample", () => {
    const p = computeMapPredictions(
      [[tm("de_mirage", null), tm("de_cache", true)]],
      [[]],
      ["de_mirage"],
    );
    expect(p.de_mirage.wr1).toBeNull();
    expect(p.de_mirage.samples1).toBe(0);
  });

  it("average kills are pooled over the same matches, regardless of outcome", () => {
    const p = computeMapPredictions(
      [
        [tm("de_mirage", true, 20), tm("de_mirage", false, 10)],
        // A match with no known outcome is excluded from the win rate but
        // included in the kills.
        [tm("de_mirage", null, 18)],
      ],
      [[tm("de_mirage", true, 12)]],
      ["de_mirage"],
    );
    expect(p.de_mirage.kills1).toBeCloseTo(16, 5); // (20+10+18)/3
    expect(p.de_mirage.samples1).toBe(2); // the win rate still comes from 2 matches
    expect(p.de_mirage.kills2).toBe(12);
  });

  it("no matches on a map means null kills", () => {
    const p = computeMapPredictions([[]], [[]], ["de_nuke"]);
    expect(p.de_nuke.kills1).toBeNull();
    expect(p.de_nuke.kills2).toBeNull();
  });
});

/** A veto card as FACEIT renders it (styles__HolderDiv + styles__Name). */
function injectVetoCard(name: string): HTMLElement {
  const card = document.createElement("div");
  card.className = "styles__HolderDiv-sc-x";
  card.innerHTML =
    `<div class="styles__Name-sc-y">${name}</div>` +
    `<div class="styles__EndSlotContainer-z"><button>BAN</button></div>`;
  document.body.appendChild(card);
  return card;
}

function mockRoomData(): void {
  fetchMatchV2Info.mockResolvedValue({
    elo: null,
    nicknames: {},
    factions: { faction1: ["a1", "a2"], faction2: ["b1", "b2"] },
    mapPool: [
      { className: "de_mirage", name: "Mirage" },
      { className: "de_nuke", name: "Nuke" },
    ],
  });
  fetchMatchRounds.mockImplementation(async (id: string) =>
    id.startsWith("a") ? [tm("de_mirage", true, 22)] : [tm("de_mirage", false, 14)],
  );
}

async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(3500);
  await vi.advanceTimersByTimeAsync(3500);
}

describe("mountMapPredictor — the overlay on veto cards", () => {
  it("draws both teams' win rates with a match count; the stronger side is green", async () => {
    vi.useFakeTimers();
    mockRoomData();
    injectVetoCard("Mirage");
    handle = mountMapPredictor("1-m");
    await flush();

    const host = document.querySelector<HTMLElement>(`[${MAP_PREDICT_ATTR}]`)!;
    expect(host).not.toBeNull();
    const shadow = host.shadowRoot!;
    const wrs = [...shadow.querySelectorAll(".mp-wr")].map((e) => e.textContent);
    expect(wrs).toEqual(["100%", "0%"]);
    expect(shadow.querySelector(".mp-wr.wr-good")!.textContent).toBe("100%");
    expect(shadow.querySelector(".mp-wr.wr-bad")!.textContent).toBe("0%");
    // Average kills sit next to the win rate, with the same comparative colour.
    const kills = [...shadow.querySelectorAll(".mp-kills")];
    expect(kills.map((e) => e.textContent)).toEqual(["22.0", "14.0"]);
    expect(kills[0]!.classList.contains("wr-good")).toBe(true);
    expect(kills[1]!.classList.contains("wr-bad")).toBe(true);
    // Each metric has its own caption: the win rate says how many matches it is
    // based on, and the kills are labelled in words (without which "22.0" would
    // read as a second percentage).
    const caps = [...shadow.querySelectorAll(".mp-cap")].map((e) => e.textContent);
    expect(caps).toEqual(["2 матча", "киллы", "2 матча", "киллы"]);
    // The crosshair icon between the metrics is gone; it only got in the way.
    expect(shadow.querySelectorAll(".mp-kills svg")).toHaveLength(0);
    // The overlay is decorative and does not intercept clicks on the card.
    expect(host.style.pointerEvents).toBe("none");
  });

  it("a map outside the sample shows a dash in both cells, in grey", async () => {
    vi.useFakeTimers();
    mockRoomData();
    injectVetoCard("Nuke");
    handle = mountMapPredictor("1-m");
    await flush();
    const shadow = document.querySelector(`[${MAP_PREDICT_ATTR}]`)!.shadowRoot!;
    const wrs = [...shadow.querySelectorAll(".mp-wr")];
    expect(wrs.map((e) => e.textContent)).toEqual(["—", "—"]);
    expect(wrs.every((e) => e.classList.contains("wr-even"))).toBe(true);
  });

  it("is idempotent across repeated passes; destroy() removes the overlays", async () => {
    vi.useFakeTimers();
    mockRoomData();
    injectVetoCard("Mirage");
    injectVetoCard("Nuke");
    handle = mountMapPredictor("1-m");
    await flush();
    await flush();
    expect(document.querySelectorAll(`[${MAP_PREDICT_ATTR}]`)).toHaveLength(2);

    handle.destroy();
    handle = null;
    expect(document.querySelectorAll(`[${MAP_PREDICT_ATTR}]`)).toHaveLength(0);
  });

  it("no data is loaded while there are no veto cards on the page", async () => {
    vi.useFakeTimers();
    mockRoomData();
    handle = mountMapPredictor("1-m");
    await flush();
    expect(fetchMatchV2Info).not.toHaveBeenCalled();
    injectVetoCard("Mirage");
    await flush();
    expect(fetchMatchV2Info).toHaveBeenCalledTimes(1);
  });

  it("colours by the ROUNDED percentages: 33.3% and 33.0% are both grey", async () => {
    vi.useFakeTimers();
    fetchMatchV2Info.mockResolvedValue({
      elo: null,
      nicknames: {},
      factions: { faction1: ["a1"], faction2: ["b1"] },
      mapPool: [{ className: "de_mirage", name: "Mirage" }],
    });
    fetchMatchRounds.mockImplementation(async (id: string) =>
      id === "a1"
        ? [tm("de_mirage", true), tm("de_mirage", false), tm("de_mirage", false)] // 33.3%
        : Array.from({ length: 100 }, (_, i) => tm("de_mirage", i < 33)), // 33.0%
    );
    injectVetoCard("Mirage");
    handle = mountMapPredictor("1-m");
    await flush();
    const wrs = [...document
      .querySelector(`[${MAP_PREDICT_ATTR}]`)!
      .shadowRoot!.querySelectorAll(".mp-wr")];
    expect(wrs.map((e) => e.textContent)).toEqual(["33%", "33%"]);
    expect(wrs.every((e) => e.classList.contains("wr-even"))).toBe(true);
  });

  it("a failed first load does not nail a dash in place: it retries after a pause", async () => {
    vi.useFakeTimers();
    fetchMatchV2Info.mockResolvedValueOnce(null); // a 429 cooldown returns null immediately
    mockRoomData(); // ...and the next call returns real data
    injectVetoCard("Mirage");
    handle = mountMapPredictor("1-m");
    await vi.advanceTimersByTimeAsync(0); // the first attempt, which failed immediately
    expect(fetchMatchV2Info).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(6000); // the first retry delay
    await flush();
    expect(fetchMatchV2Info).toHaveBeenCalledTimes(2);
    const shadow = document.querySelector(`[${MAP_PREDICT_ATTR}]`)!.shadowRoot!;
    expect([...shadow.querySelectorAll(".mp-wr")].map((e) => e.textContent)).toEqual([
      "100%",
      "0%",
    ]);
  });

  it("retries are FINITE: a persistent failure does not hammer the whole room", async () => {
    vi.useFakeTimers();
    fetchMatchV2Info.mockResolvedValue(null); // always fails
    injectVetoCard("Mirage");
    handle = mountMapPredictor("1-m");
    await vi.advanceTimersByTimeAsync(0);
    // The three delays in the list (5s/20s/60s), plus generous headroom.
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    // One first attempt plus three retries, then silence, rather than twelve
    // requests a minute.
    expect(fetchMatchV2Info).toHaveBeenCalledTimes(4);
  });

  it("empty stats for the whole roster render a dash, not \"0 matches\" on both sides", async () => {
    vi.useFakeTimers();
    mockRoomData();
    // When FACEIT's own statistics service fails it answers 200 with empty
    // match rounds. The predictor used to compute from that emptiness and nail
    // a zero-match reading onto both teams, which is indistinguishable from an
    // honest "no data for this map".
    fetchMatchRounds.mockResolvedValue([]);
    injectVetoCard("Mirage");
    handle = mountMapPredictor("1-m");
    await flush();

    const shadow = document.querySelector(`[${MAP_PREDICT_ATTR}]`)!.shadowRoot!;
    expect(shadow.querySelector(".mp-loading")!.textContent).toBe("—");
    expect(shadow.querySelectorAll(".mp-cap")).toHaveLength(0);
    // ...and that is a reason to ask again, not a final answer.
    expect(fetchMatchV2Info.mock.calls.length).toBeGreaterThan(1);
  });

  it("a match with no map pool is a final refusal, with no retries", async () => {
    vi.useFakeTimers();
    fetchMatchV2Info.mockResolvedValue({
      elo: null,
      nicknames: {},
      factions: { faction1: [], faction2: [] },
      mapPool: [],
    });
    injectVetoCard("Mirage");
    handle = mountMapPredictor("1-m");
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(fetchMatchV2Info).toHaveBeenCalledTimes(1);
  });

  it("roster rounds go out in batches, not as one burst of ten", async () => {
    vi.useFakeTimers();
    fetchMatchV2Info.mockResolvedValue({
      elo: null,
      nicknames: {},
      factions: {
        faction1: ["a1", "a2", "a3", "a4", "a5"],
        faction2: ["b1", "b2", "b3", "b4", "b5"],
      },
      mapPool: [{ className: "de_mirage", name: "Mirage" }],
    });
    let peak = 0;
    let live = 0;
    fetchMatchRounds.mockImplementation(async () => {
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 10));
      live--;
      return [tm("de_mirage", true)];
    });
    injectVetoCard("Mirage");
    handle = mountMapPredictor("1-m");
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchMatchRounds).toHaveBeenCalledTimes(10);
    expect(peak).toBeLessThanOrEqual(4); // CHUNK_SIZE
  });
});

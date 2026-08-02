import { afterEach, describe, expect, it } from "vitest";

import {
  clearNickBadges,
  mountRegionFlag,
  mountStreakBadge,
  REGION_FLAG_ATTR,
  STREAK_ATTR,
} from "../../src/content/room/nick-badges";
import { HWM_ATTR, mountHwmBadge, type HwmStrings } from "../../src/content/room/have-we-met-ui";
import { computeStreak } from "../../src/content/room/recent-stats";
import type { MatchRound } from "../../src/content/room/faceit-internal-api";

afterEach(() => {
  clearNickBadges();
  document.body.innerHTML = "";
});

function round(win: boolean | null, matchId = `m-${Math.random()}`): MatchRound {
  return {
    matchId,
    roundNumber: 1,
    win,
    kills: 10,
    deaths: 10,
    damage: 1000,
    roundsPlayed: 20,
    map: "de_mirage",
    kd: 1,
    kr: 0.5,
    rws: 8,
    rating: 1,
  };
}

describe("computeStreak", () => {
  it("counts back from the most recent match to the first different result", () => {
    const s = computeStreak([round(true), round(true), round(true), round(false)])!;
    expect(s).toEqual({ type: "win", count: 3, capped: false });
  });

  it("a losing streak", () => {
    const s = computeStreak([round(false), round(false), round(true)])!;
    expect(s).toEqual({ type: "loss", count: 2, capped: false });
  });

  it("capped when the WHOLE sample is one streak (drawn as N+)", () => {
    const s = computeStreak([round(true), round(true)])!;
    expect(s).toEqual({ type: "win", count: 2, capped: true });
  });

  it("null for an empty list, and for an unknown result on the last match", () => {
    expect(computeStreak(null)).toBeNull();
    expect(computeStreak([])).toBeNull();
    expect(computeStreak([round(null), round(true)])).toBeNull();
  });

  it("an unknown result ENDS the streak, and does not count as a loss", () => {
    const s = computeStreak([round(true), round(null), round(true)])!;
    expect(s).toEqual({ type: "win", count: 1, capped: false });
  });

  it("a best-of-three counts as ONE match by map majority (2-1 does not break a streak)", () => {
    // A recent best-of-three won 2-1 (the server returns the lost map first),
    // then two won single maps: the streak is 3 MATCHES, not a break on a map.
    const s = computeStreak([
      round(false, "bo3"),
      round(true, "bo3"),
      round(true, "bo3"),
      round(true, "solo-1"),
      round(true, "solo-2"),
    ])!;
    expect(s).toEqual({ type: "win", count: 3, capped: true });
  });

  it("a 2-0 best-of-three does not double the count; a map draw ends the streak", () => {
    const s = computeStreak([
      round(true, "a"),
      round(true, "a"),
      round(true, "b"),
      round(true, "b"),
      round(false, "tie"),
      round(true, "tie"),
      round(true, "older"),
    ])!;
    // Two 2-0 best-of-threes = 2 matches; a match with equal maps is undecided
    // and ends the streak.
    expect(s).toEqual({ type: "win", count: 2, capped: false });
  });
});

function makeCard(nickname = "quiet_harbor"): { card: HTMLElement; nick: HTMLElement } {
  const card = document.createElement("div");
  const line = document.createElement("div");
  const nick = document.createElement("span");
  nick.textContent = nickname;
  const elo = document.createElement("span");
  elo.textContent = "2260";
  line.append(nick, elo);
  card.appendChild(line);
  document.body.appendChild(card);
  return { card, nick };
}

describe("mountRegionFlag — the region flag BEFORE the nickname", () => {
  it("inserts an img from FACEIT's own CDN directly before the nickname", () => {
    const { card, nick } = makeCard();
    mountRegionFlag(card, "quiet_harbor", "ru");
    const host = card.querySelector<HTMLElement>(`[${REGION_FLAG_ATTR}]`)!;
    expect(host).not.toBeNull();
    expect(nick.previousElementSibling).toBe(host);
    const img = host.shadowRoot!.querySelector("img")!;
    expect(img.getAttribute("src")).toBe(
      "https://cdn-frontend.faceit.com/web/112-1536332382/src/app/assets/images-compress/flags/RU.png",
    );
    expect(img.getAttribute("alt")).toBe("ru");
  });

  it("a broken image HIDES the host but does not remove it, so a repeat mount adds nothing (no remount loop)", () => {
    const { card } = makeCard();
    mountRegionFlag(card, "quiet_harbor", "xx");
    const host = card.querySelector<HTMLElement>(`[${REGION_FLAG_ATTR}]`)!;
    const img = host.shadowRoot!.querySelector("img")!;
    img.dispatchEvent(new Event("error"));
    // The host is still in the DOM (the idempotency marker is alive), just hidden.
    expect(card.querySelector(`[${REGION_FLAG_ATTR}]`)).toBe(host);
    expect(host.style.display).toBe("none");
    // The apply cycle calls mount again; no duplicate appears.
    mountRegionFlag(card, "quiet_harbor", "xx");
    expect(card.querySelectorAll(`[${REGION_FLAG_ATTR}]`)).toHaveLength(1);
  });

  it("the image is hidden until load, appears in one step, and is decorative to the mouse", () => {
    const { card } = makeCard();
    mountRegionFlag(card, "quiet_harbor", "ru");
    const host = card.querySelector<HTMLElement>(`[${REGION_FLAG_ATTR}]`)!;
    const img = host.shadowRoot!.querySelector("img")!;
    expect(img.classList.contains("loaded")).toBe(false);
    img.dispatchEvent(new Event("load"));
    expect(img.classList.contains("loaded")).toBe(true);
    expect(host.style.pointerEvents).toBe("none");
    expect(img.draggable).toBe(false);
  });

  it("is idempotent; an empty country code or a missing nickname mounts nothing", () => {
    const { card } = makeCard();
    mountRegionFlag(card, "quiet_harbor", "ru");
    mountRegionFlag(card, "quiet_harbor", "ru");
    expect(card.querySelectorAll(`[${REGION_FLAG_ATTR}]`)).toHaveLength(1);

    const bare = document.createElement("div");
    document.body.appendChild(bare);
    mountRegionFlag(bare, "ghost", "ru");
    expect(bare.querySelector(`[${REGION_FLAG_ATTR}]`)).toBeNull();

    const { card: c2 } = makeCard("second");
    mountRegionFlag(c2, "second", "");
    expect(c2.querySelector(`[${REGION_FLAG_ATTR}]`)).toBeNull();
  });
});

describe("mountStreakBadge — the streak badge AFTER the nickname", () => {
  it("draws a green win badge with a FLAME and a counter", () => {
    const { card, nick } = makeCard();
    mountStreakBadge(card, "quiet_harbor", { type: "win", count: 5, capped: false });
    const host = card.querySelector<HTMLElement>(`[${STREAK_ATTR}]`)!;
    expect(nick.nextElementSibling).toBe(host);
    const badge = host.shadowRoot!.querySelector(".streak")!;
    expect(badge.classList.contains("win")).toBe(true);
    expect(badge.querySelector(".n")!.textContent).toBe("5");
    // win = lucide flame (one path), loss = trending-down (two polylines).
    expect(badge.querySelectorAll("svg path")).toHaveLength(1);
  });

  it("the loss badge uses a DOWNWARD TREND; capped renders as N+", () => {
    const { card } = makeCard();
    mountStreakBadge(card, "quiet_harbor", { type: "loss", count: 30, capped: true });
    const badge = card
      .querySelector(`[${STREAK_ATTR}]`)!
      .shadowRoot!.querySelector(".streak")!;
    expect(badge.classList.contains("loss")).toBe(true);
    expect(badge.querySelector(".n")!.textContent).toBe("30+");
    // trending-down: two polylines, the trend line plus the arrow.
    expect(badge.querySelectorAll("svg polyline")).toHaveLength(2);
  });

  it("threshold: a streak of one match is not shown", () => {
    const { card } = makeCard();
    mountStreakBadge(card, "quiet_harbor", { type: "win", count: 1, capped: false });
    expect(card.querySelector(`[${STREAK_ATTR}]`)).toBeNull();
  });

  it("order: nickname → streak → have-we-met, whatever order they mount in", () => {
    const strings: HwmStrings = {
      ariaFor: "Совместные матчи с {name}",
      withLabel: "Вместе",
      againstLabel: "Против",
      totalLabel: "матча",
      winRate: "{pct}% побед",
      now: "сейчас",
      agoMin: "{n}м",
      agoHour: "{n}ч",
      agoDay: "{n}д",
      agoWeek: "{n}нед",
      agoMonth: "{n}мес",
    };
    const summary = {
      total: 2,
      withCount: 2,
      againstCount: 0,
      withRecord: { wins: 1, losses: 1 },
      againstRecord: { wins: 0, losses: 0 },
      matches: [],
    };

    // hwm before the streak: the streak squeezes in between nickname and hwm.
    const a = makeCard("first");
    mountHwmBadge(a.card, "first", summary, strings);
    mountStreakBadge(a.card, "first", { type: "win", count: 3, capped: false });
    expect(a.nick.nextElementSibling!.getAttribute(STREAK_ATTR)).not.toBeNull();
    expect(
      a.nick.nextElementSibling!.nextElementSibling!.getAttribute(HWM_ATTR),
    ).not.toBeNull();

    // streak before hwm: hwm goes AFTER the streak.
    const b = makeCard("second");
    mountStreakBadge(b.card, "second", { type: "loss", count: 2, capped: false });
    mountHwmBadge(b.card, "second", summary, strings);
    expect(b.nick.nextElementSibling!.getAttribute(STREAK_ATTR)).not.toBeNull();
    expect(
      b.nick.nextElementSibling!.nextElementSibling!.getAttribute(HWM_ATTR),
    ).not.toBeNull();
  });
});

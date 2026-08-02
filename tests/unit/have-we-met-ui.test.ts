import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearHwmUi,
  closeHwmPopover,
  HWM_ATTR,
  HWM_POPOVER_ID,
  mountHwmBadge,
  type HwmMatchRef,
  type HwmStrings,
  type HwmSummary,
} from "../../src/content/room/have-we-met-ui";

afterEach(() => {
  clearHwmUi();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const STRINGS: HwmStrings = {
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

function matchRef(partial: Partial<HwmMatchRef>): HwmMatchRef {
  return {
    matchId: "1-aaaa",
    map: "de_mirage",
    endTime: "2026-07-29T09:00:00Z",
    relation: "with",
    result: "win",
    ...partial,
  };
}

function summary(partial: Partial<HwmSummary> = {}): HwmSummary {
  return {
    total: 3,
    withCount: 2,
    againstCount: 1,
    withRecord: { wins: 2, losses: 0 },
    againstRecord: { wins: 0, losses: 1 },
    matches: [
      matchRef({ matchId: "1-aaaa", map: "de_mirage", relation: "with", result: "win" }),
      matchRef({ matchId: "1-bbbb", map: "de_dust2", relation: "against", result: "loss" }),
      matchRef({ matchId: "1-cccc", map: "de_ancient", relation: "with", result: undefined }),
    ],
    ...partial,
  };
}

function makeCard(): HTMLElement {
  const card = document.createElement("div");
  document.body.appendChild(card);
  return card;
}

function badgeBtn(card: HTMLElement): HTMLButtonElement {
  const host = card.querySelector(`[${HWM_ATTR}]`)!;
  return host.shadowRoot!.querySelector(".hwm-btn")!;
}

function popHost(): HTMLElement | null {
  return document.getElementById(HWM_POPOVER_ID);
}

function popShadow(): ShadowRoot {
  return popHost()!.shadowRoot!;
}

describe("mountHwmBadge — the badge on a player's card", () => {
  /** A card with a nickname leaf, as on a live FACEIT page. */
  function makeCardWithNick(nickname: string): { card: HTMLElement; nick: HTMLElement } {
    const card = makeCard();
    const line = document.createElement("div");
    const nick = document.createElement("span");
    nick.textContent = nickname;
    const elo = document.createElement("span");
    elo.textContent = "2260";
    line.append(nick, elo);
    card.appendChild(line);
    return { card, nick };
  }

  it("is idempotent: mounting again does not add a second badge", () => {
    const card = makeCard();
    mountHwmBadge(card, "z3ncore", summary(), STRINGS);
    mountHwmBadge(card, "z3ncore", summary(), STRINGS);
    expect(card.querySelectorAll(`[${HWM_ATTR}]`)).toHaveLength(1);
  });

  it("the button carries the total, an aria-label with the nickname, and aria-haspopup", () => {
    const card = makeCard();
    mountHwmBadge(card, "z3ncore", summary(), STRINGS);
    const btn = badgeBtn(card);
    expect(btn.textContent).toContain("3");
    expect(btn.getAttribute("aria-label")).toBe("Совместные матчи с z3ncore");
    expect(btn.getAttribute("aria-haspopup")).toBe("dialog");
    // The host is the card's LAST child (the fallback overlay: no nickname leaf).
    expect(card.lastElementChild).toBe(card.querySelector(`[${HWM_ATTR}]`));
  });

  it("with a nickname leaf it goes INLINE right after the nickname, not as an overlay", () => {
    const { card, nick } = makeCardWithNick("quiet_harbor");
    mountHwmBadge(card, "quiet_harbor", summary(), STRINGS);
    const host = card.querySelector<HTMLElement>(`[${HWM_ATTR}]`)!;
    // Directly after the nickname, on the same line, as an inline element.
    expect(nick.nextElementSibling).toBe(host);
    expect(host.style.display).toBe("inline-flex");
    expect(host.style.marginLeft).toBe("6px");
    // The inline variant: no overlay class, and no forced relative on the card.
    expect(badgeBtn(card).classList.contains("hwm-btn--overlay")).toBe(false);
    expect(card.style.position).toBe("");
  });

  it("matches the nickname case-INsensitively, like the finders that located the card", () => {
    // Case differs between the API and the DOM; a case-sensitive miss would
    // fall back to the overlay and its layout collision.
    const { card, nick } = makeCardWithNick("Z3ncore");
    mountHwmBadge(card, "z3ncore", summary(), STRINGS);
    expect(nick.nextElementSibling).toBe(card.querySelector(`[${HWM_ATTR}]`));
    expect(badgeBtn(card).classList.contains("hwm-btn--overlay")).toBe(false);
  });

  it("is idempotent on the INLINE path too (every apply pass calls mount again)", () => {
    const { card, nick } = makeCardWithNick("quiet_harbor");
    mountHwmBadge(card, "quiet_harbor", summary(), STRINGS);
    mountHwmBadge(card, "quiet_harbor", summary(), STRINGS);
    expect(card.querySelectorAll(`[${HWM_ATTR}]`)).toHaveLength(1);
    expect(nick.nextElementSibling).toBe(card.querySelector(`[${HWM_ATTR}]`));
  });

  it("the inline badge binds to the VISIBLE nickname (an anonymised pseudonym)", () => {
    const { card, nick } = makeCardWithNick("Voltaris");
    mountHwmBadge(card, "Voltaris", summary(), STRINGS);
    expect(nick.nextElementSibling).toBe(card.querySelector(`[${HWM_ATTR}]`));
  });

  it("total=0 mounts nothing at all", () => {
    const card = makeCard();
    mountHwmBadge(
      card,
      "noob",
      summary({ total: 0, withCount: 0, againstCount: 0, matches: [] }),
      STRINGS,
    );
    expect(card.querySelector(`[${HWM_ATTR}]`)).toBeNull();
  });

  it("fallback overlay: gives a static card position:relative and the class", () => {
    const card = makeCard();
    mountHwmBadge(card, "a", summary(), STRINGS);
    expect(card.style.position).toBe("relative");
    expect(badgeBtn(card).classList.contains("hwm-btn--overlay")).toBe(true);

    const abs = makeCard();
    abs.style.position = "absolute";
    mountHwmBadge(abs, "b", summary(), STRINGS);
    expect(abs.style.position).toBe("absolute");
  });
});

describe("popover", () => {
  it("a click opens a single popover carrying the summary data", () => {
    const card = makeCard();
    mountHwmBadge(card, "z3ncore", summary(), STRINGS);
    badgeBtn(card).click();

    const host = popHost()!;
    expect(host.parentElement).toBe(document.body);
    expect(host.getAttribute(HWM_ATTR)).not.toBeNull();
    const shadow = popShadow();

    // Header: nickname plus total.
    expect(shadow.querySelector(".hwm-name")!.textContent).toBe("z3ncore");
    expect(shadow.querySelector(".hwm-total")!.textContent).toBe("3");

    // Tiles: the with/against counts and the W/L lines.
    const nums = [...shadow.querySelectorAll(".hwm-num")].map((n) => n.textContent);
    expect(nums).toEqual(["2", "1"]);
    const recs = [...shadow.querySelectorAll(".hwm-rec")].map((n) => n.textContent);
    expect(recs).toEqual(["2W 0L", "0W 1L"]);
    const bars = shadow.querySelectorAll(".hwm-bar");
    expect(bars[0]!.getAttribute("aria-label")).toBe("100% побед");
    expect((bars[0]!.querySelector(".hwm-bar-win") as HTMLElement).style.width).toBe("100%");
    expect(bars[1]!.getAttribute("aria-label")).toBe("0% побед");

    // Rows are links to the rooms, in the same order as summary.matches.
    const rows = [...shadow.querySelectorAll<HTMLAnchorElement>(".hwm-row")];
    expect(rows.map((r) => r.getAttribute("href"))).toEqual([
      "https://www.faceit.com/ru/cs2/room/1-aaaa",
      "https://www.faceit.com/ru/cs2/room/1-bbbb",
      "https://www.faceit.com/ru/cs2/room/1-cccc",
    ]);
    expect(rows[0]!.getAttribute("target")).toBe("_blank");
    expect(rows[0]!.getAttribute("rel")).toBe("noopener");
    expect(rows.map((r) => r.querySelector(".hwm-map")!.textContent)).toEqual([
      "de_mirage",
      "de_dust2",
      "de_ancient",
    ]);
  });

  it("row badges show W, L or a dash according to the result", () => {
    const card = makeCard();
    mountHwmBadge(card, "x", summary(), STRINGS);
    badgeBtn(card).click();
    const wls = [...popShadow().querySelectorAll(".hwm-wl")];
    expect(wls.map((w) => w.textContent)).toEqual(["W", "L", "–"]);
    expect(wls[0]!.classList.contains("hwm-wl--win")).toBe(true);
    expect(wls[1]!.classList.contains("hwm-wl--loss")).toBe(true);
    expect(wls[2]!.classList.contains("hwm-wl--na")).toBe(true);
  });

  it("a 0/0 record still shows \"0W 0L\" for tile symmetry, over a grey bar with no shares", () => {
    const card = makeCard();
    mountHwmBadge(
      card,
      "x",
      summary({ againstRecord: { wins: 0, losses: 0 } }),
      STRINGS,
    );
    badgeBtn(card).click();
    const tiles = popShadow().querySelectorAll(".hwm-stat");
    const against = tiles[1]!;
    expect(against.querySelector(".hwm-rec")!.textContent).toBe("0W 0L");
    const bar = against.querySelector(".hwm-bar")!;
    expect(bar.classList.contains("hwm-bar--na")).toBe(true);
    expect(bar.querySelector(".hwm-bar-win")).toBeNull();
    expect(bar.querySelector(".hwm-bar-loss")).toBeNull();
  });

  it("the bar is built from both shares: 0W 1L is solid red", () => {
    const card = makeCard();
    mountHwmBadge(
      card,
      "x",
      summary({
        withRecord: { wins: 0, losses: 1 },
        againstRecord: { wins: 3, losses: 1 },
      }),
      STRINGS,
    );
    badgeBtn(card).click();
    const bars = popShadow().querySelectorAll(".hwm-bar");
    // A single loss: the red share spans the full width and there is no green.
    expect((bars[0]!.querySelector(".hwm-bar-win") as HTMLElement).style.width).toBe("0%");
    expect((bars[0]!.querySelector(".hwm-bar-loss") as HTMLElement).style.width).toBe("100%");
    // 3W 1L splits 75/25.
    expect((bars[1]!.querySelector(".hwm-bar-win") as HTMLElement).style.width).toBe("75%");
    expect((bars[1]!.querySelector(".hwm-bar-loss") as HTMLElement).style.width).toBe("25%");
  });

  it("clicking the same button again closes it", () => {
    const card = makeCard();
    mountHwmBadge(card, "x", summary(), STRINGS);
    const btn = badgeBtn(card);
    btn.click();
    expect(popHost()).not.toBeNull();
    btn.click();
    expect(popHost()).toBeNull();
  });

  it("clicking another button reopens it with that button's data", () => {
    const card1 = makeCard();
    const card2 = makeCard();
    mountHwmBadge(card1, "first", summary(), STRINGS);
    mountHwmBadge(
      card2,
      "second",
      summary({
        total: 7,
        withCount: 7,
        againstCount: 0,
        withRecord: { wins: 4, losses: 3 },
        againstRecord: { wins: 0, losses: 0 },
        matches: [matchRef({ matchId: "1-zzzz", map: "de_nuke" })],
      }),
      STRINGS,
    );

    badgeBtn(card1).click();
    expect(popShadow().querySelector(".hwm-name")!.textContent).toBe("first");

    badgeBtn(card2).click();
    // Still exactly one popover, now carrying the second button's data.
    expect(document.querySelectorAll(`#${HWM_POPOVER_ID}`)).toHaveLength(1);
    const shadow = popShadow();
    expect(shadow.querySelector(".hwm-name")!.textContent).toBe("second");
    expect(shadow.querySelector(".hwm-total")!.textContent).toBe("7");
    expect(shadow.querySelectorAll(".hwm-row")).toHaveLength(1);
    expect(shadow.querySelector(".hwm-row")!.getAttribute("href")).toBe(
      "https://www.faceit.com/ru/cs2/room/1-zzzz",
    );
  });

  it("Escape closes it", () => {
    const card = makeCard();
    mountHwmBadge(card, "x", summary(), STRINGS);
    badgeBtn(card).click();
    expect(popHost()).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(popHost()).toBeNull();
  });

  it("a click outside closes it", () => {
    const card = makeCard();
    mountHwmBadge(card, "x", summary(), STRINGS);
    badgeBtn(card).click();
    expect(popHost()).not.toBeNull();
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(popHost()).toBeNull();
  });

  it("closeHwmPopover is a no-op with no popover open", () => {
    expect(() => closeHwmPopover()).not.toThrow();
  });
});

describe("relative time in the rows", () => {
  function agoTexts(matches: HwmMatchRef[]): string[] {
    const card = makeCard();
    mountHwmBadge(
      card,
      "x",
      summary({ total: matches.length, matches }),
      STRINGS,
    );
    badgeBtn(card).click();
    return [...popShadow().querySelectorAll(".hwm-ago")].map((n) => n.textContent ?? "");
  }

  it("under 60s uses strings.now, 3 hours renders as hours, and epoch seconds work too", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-29T12:00:00Z"));
    const threeHoursAgoSec = Math.floor(new Date("2026-07-29T09:00:00Z").getTime() / 1000);
    const texts = agoTexts([
      matchRef({ matchId: "1-a", endTime: "2026-07-29T11:59:30Z" }),
      matchRef({ matchId: "1-b", endTime: "2026-07-29T09:00:00Z" }),
      matchRef({ matchId: "1-c", endTime: String(threeHoursAgoSec) }),
      matchRef({ matchId: "1-d", endTime: "not-a-date" }),
    ]);
    expect(texts).toEqual(["сейчас", "3ч", "3ч", ""]);
  });

  it("minutes, days, weeks and months", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-29T12:00:00Z"));
    const texts = agoTexts([
      matchRef({ matchId: "1-a", endTime: "2026-07-29T11:15:00Z" }), // 45 minutes
      matchRef({ matchId: "1-b", endTime: "2026-07-27T12:00:00Z" }), // 2 days
      matchRef({ matchId: "1-c", endTime: "2026-07-14T12:00:00Z" }), // 15 days, shown as 2 weeks
      matchRef({ matchId: "1-d", endTime: "2026-04-29T12:00:00Z" }), // 91 days, shown as 3 months
    ]);
    expect(texts).toEqual(["45м", "2д", "2нед", "3мес"]);
  });

  it("suffixes arrive as STRINGS, so the English UI shows no Russian abbreviations", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-29T12:00:00Z"));
    const EN: HwmStrings = {
      ariaFor: "Shared match history with {name}",
      withLabel: "With",
      againstLabel: "Versus",
      totalLabel: "matches",
      winRate: "{pct}% win rate",
      now: "now",
      agoMin: "{n}m",
      agoHour: "{n}h",
      agoDay: "{n}d",
      agoWeek: "{n}w",
      agoMonth: "{n}mo",
    };
    const matches = [
      matchRef({ matchId: "1-a", endTime: "2026-07-29T11:15:00Z" }), // 45m
      matchRef({ matchId: "1-b", endTime: "2026-07-29T09:00:00Z" }), // 3h
      matchRef({ matchId: "1-c", endTime: "2026-07-27T12:00:00Z" }), // 2d
      matchRef({ matchId: "1-d", endTime: "2026-07-14T12:00:00Z" }), // 2w
      matchRef({ matchId: "1-e", endTime: "2026-04-29T12:00:00Z" }), // 3mo
    ];
    const card = makeCard();
    mountHwmBadge(card, "x", summary({ total: matches.length, matches }), EN);
    badgeBtn(card).click();
    const texts = [...popShadow().querySelectorAll(".hwm-ago")].map(
      (n) => n.textContent ?? "",
    );
    expect(texts).toEqual(["45m", "3h", "2d", "2w", "3mo"]);
  });
});

describe("clearHwmUi", () => {
  it("removes every badge and the open popover", () => {
    const card1 = makeCard();
    const card2 = makeCard();
    mountHwmBadge(card1, "a", summary(), STRINGS);
    mountHwmBadge(card2, "b", summary(), STRINGS);
    badgeBtn(card1).click();
    expect(popHost()).not.toBeNull();

    clearHwmUi();
    expect(document.querySelectorAll(`[${HWM_ATTR}]`)).toHaveLength(0);
    expect(popHost()).toBeNull();
  });
});

describe("placement against a real FACEIT room fixture", () => {
  it("the badge goes inline right after Nickname__Name, not as an overlay", () => {
    const html = readFileSync("tests/fixtures/faceit-room.html", "utf8");
    document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
    const card = document.querySelector<HTMLElement>(
      '[class*="ListContentPlayer__Holder"]',
    )!;
    expect(card).not.toBeNull();
    const nick = card.querySelector<HTMLElement>('[class*="Nickname__Name"]')!;
    const nickname = (nick.textContent ?? "").trim();
    expect(nickname.length).toBeGreaterThan(0);

    mountHwmBadge(card, nickname, summary(), STRINGS);
    const host = card.querySelector<HTMLElement>(`[${HWM_ATTR}]`)!;
    expect(host).not.toBeNull();
    // Right after the nickname element, not after some other leaf of the card.
    expect(nick.nextElementSibling).toBe(host);
    expect(host.style.display).toBe("inline-flex");
    expect(badgeBtn(card).classList.contains("hwm-btn--overlay")).toBe(false);
  });
});

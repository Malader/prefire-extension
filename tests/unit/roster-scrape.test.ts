import { beforeEach, describe, expect, it } from "vitest";
import { scrapeRosterEntry, scrapeRoomRoster } from "../../src/content/room/roster-scrape";
import { INLINE_ATTR } from "../../src/content/shared/injected-attrs";

/** A FACEIT-like roster row: flag, avatar, nickname, ELO, level icon, stats. */
function faceitRow(nick = "dravenko"): HTMLElement {
  document.body.innerHTML = `
    <div class="ListContentPlayer__Holder-sc-x" id="row">
      <img src="https://distribution.faceit-cdn.net/images/flags/v1/ru.jpg" alt="Russia">
      <img src="https://distribution.faceit-cdn.net/images/avatars/abc-123.jpg" alt="${nick}">
      <span class="Nickname__Name-sc-y">${nick}</span>
      <span>2357</span>
      <img src="https://cdn-frontend.faceit-cdn.net/web/assets/skill_level_10.svg" alt="skill level 10">
      <div class="stats"><span>4 637</span><span>14</span><span>0,78</span><span>70,88</span><span>52 %</span></div>
    </div>`;
  return document.getElementById("row")!;
}

describe("scrapeRosterEntry", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("takes the avatar by alt=nickname rather than the flag", () => {
    const e = scrapeRosterEntry(faceitRow(), "dravenko");
    expect(e.avatar).toContain("/avatars/abc-123.jpg");
  });

  it("does NOT take a decorative frame: a real avatar with no alt wins", () => {
    document.body.innerHTML = `
      <div id="row">
        <div class="AvatarWithFrame__Holder-sc">
          <img class="AvatarFrame__Image-sc" src="https://assets.faceit-cdn.net/avatar-frames/neon_dragon.png" alt="">
          <img class="Avatar__Image-sc" src="https://distribution.faceit-cdn.net/images/abc-real.jpg" alt="">
        </div>
        <span>1752</span>
      </div>`;
    const e = scrapeRosterEntry(document.getElementById("row")!, "dedTuXoH");
    expect(e.avatar).toContain("abc-real.jpg");
    expect(e.avatar).not.toContain("avatar-frames");
  });

  it("a frame is not taken even when the row has no real avatar", () => {
    document.body.innerHTML = `
      <div id="row">
        <img class="AvatarFrame__Image-sc" src="https://assets.faceit-cdn.net/avatar-frames/neon.png" alt="">
        <span>1752</span>
      </div>`;
    const e = scrapeRosterEntry(document.getElementById("row")!, "x");
    expect(e.avatar).toBeUndefined();
  });

  it("random images with no avatar markers are not taken (the API fallback applies)", () => {
    document.body.innerHTML = `
      <div id="row"><img src="https://x/some/banner.png" alt=""><span>1500</span></div>`;
    const e = scrapeRosterEntry(document.getElementById("row")!, "x");
    expect(e.avatar).toBeUndefined();
  });

  it("takes ELO as a clean 3-4 digit number, ignoring separated numbers and percentages", () => {
    const e = scrapeRosterEntry(faceitRow(), "dravenko");
    expect(e.elo).toBe(2357);
  });

  it("reads ELO split across several text nodes by React comments", () => {
    document.body.innerHTML = `<div id="row"><span>1<!-- -->752</span></div>`;
    const e = scrapeRosterEntry(document.getElementById("row")!, "x");
    expect(e.elo).toBe(1752);
  });

  it("ignores a 3-digit number INSIDE the extension's own strip and takes the real ELO", () => {
    // The injected strip ([data-prefire-inline]) can contain a "clean" 3-digit
    // number (for example 100 in the scout indicator) AND comes EARLIER in the
    // DOM than the ELO, so pickElo has to exclude it and take FACEIT's value.
    document.body.innerHTML = `
      <div id="row">
        <span class="Nickname__Name-sc">Nomad</span>
        <div ${INLINE_ATTR}="1"><span class="scout">100</span></div>
        <span>2357</span>
      </div>`;
    const e = scrapeRosterEntry(document.getElementById("row")!, "Nomad");
    expect(e.elo).toBe(2357);
  });

  it("reads the level from a skill-level icon's alt or src", () => {
    const e = scrapeRosterEntry(faceitRow(), "dravenko");
    expect(e.level).toBe(10);
  });

  it("reads the level from an svg icon with a skill class, without confusing it with the streak", () => {
    document.body.innerHTML = `
      <div id="row">
        <span class="WinStreak-sc"><svg><text>2</text></svg></span>
        <div class="SkillIcon__Holder-sc"><svg><text>9</text></svg></div>
      </div>`;
    const e = scrapeRosterEntry(document.getElementById("row")!, "x");
    expect(e.level).toBe(9);
  });

  it("reads the level from a SkillIcon <title> (an SVG with decoy <text> nodes)", () => {
    // The level is drawn as an inline icon: the label sits in a child <title>
    // ("Skill level 10"), while the number itself is duplicated across a dozen
    // decoy <text> nodes (1..10, ?). The title is what must be read, otherwise
    // the level is silently lost.
    document.body.innerHTML = `
      <div id="row">
        <svg class="SkillIcon__StyledSvg-sc-6381d2e8-0 gAcHPu"><title>Skill level 10</title>
          <text class="level-number n1">1</text><text class="level-number n10">10</text>
          <text class="level-number nq">?</text></svg>
      </div>`;
    const e = scrapeRosterEntry(document.getElementById("row")!, "x");
    expect(e.level).toBe(10);
  });

  it("an avatar set through inline background-image on an Avatar wrapper", () => {
    document.body.innerHTML = `
      <div id="row">
        <div class="Avatar__Holder-sc" style="background-image:url('https://distribution.faceit-cdn.net/images/bg-ava.jpg')"></div>
      </div>`;
    const e = scrapeRosterEntry(document.getElementById("row")!, "x");
    expect(e.avatar).toContain("bg-ava.jpg");
  });

  it("an empty row yields an empty result (the API fallback is the caller's job)", () => {
    document.body.innerHTML = `<div id="row"><span>no data here</span></div>`;
    const e = scrapeRosterEntry(document.getElementById("row")!, "x");
    expect(e).toEqual({});
  });
});

describe("scrapeRoomRoster", () => {
  it("finds the row by nickname (Nickname__Name) and builds a map of lowercase nicknames", () => {
    faceitRow("Nomad");
    const map = scrapeRoomRoster(["Nomad", "ghost_player"]);
    expect(map.get("nomad")?.elo).toBe(2357);
    expect(map.get("nomad")?.level).toBe(10);
    expect(map.has("ghost_player")).toBe(false);
  });
});

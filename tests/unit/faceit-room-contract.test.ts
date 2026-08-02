// DOM CONTRACT TEST, the fast tripwire for FACEIT markup drift.
//
// Unlike the other unit tests (which feed the scrapers hand-written rows), this
// runs the real binders + scrapers against tests/fixtures/faceit-room.html, a
// snapshot captured from a LIVE, logged-in CS2 match room (web-next frontend).
// So when FACEIT reshapes its roster markup and someone refreshes the snapshot,
// the broken selector turns this red and the failing check names exactly what
// moved, instead of the overlay silently going blank in production while green
// synthetic fixtures keep passing.
//
// The nicknames and identifiers in the fixture are fictional: the capture was
// anonymised before it was committed.

import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { auditFaceitRoom } from "../../src/content/room/faceit-audit";
import {
  nicknameAnchorWithin,
  rosterCellForPlayer,
} from "../../src/content/room/room-inline-layer";
import { scrapeRosterEntry } from "../../src/content/room/roster-scrape";
import { parseMatchIdFromUrl } from "../../src/content/room/room-detector";
import { parseNicknameFromUrl } from "../../src/content/profile/profile-detector";

// vitest runs from the package root, so a repo-relative path resolves the
// fixture. (We can't anchor on import.meta.url here the way the extractor does:
// under vitest import.meta.url isn't a file: URL, so fileURLToPath throws.)
const FIXTURE = readFileSync("tests/fixtures/faceit-room.html", "utf8");

/** Mount only the captured <body> into the test document. */
function mountRoom(html = FIXTURE): void {
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  document.body.innerHTML = body;
}

/** The 10 players in the captured room, in DOM order. */
const ROSTER = [
  "Nomad",
  "QA_Turbine",
  "node_x7",
  "Vector-one",
  "qwzrtplmnbvx",
  "PixelKid",
  "mmmoret",
  "Zephyr",
  "ba7cone",
  "sunflare",
];

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("FACEIT room DOM contract (real captured snapshot)", () => {
  it("passes the whole audit against the live markup", () => {
    mountRoom();
    const audit = auditFaceitRoom(document);
    // If this fails, read the failing check name(s), that's the dependency that
    // FACEIT moved. Re-capture the fixture and fix the selector/scraper.
    expect(audit.checks.filter((c) => !c.ok)).toEqual([]);
    expect(audit.ok).toBe(true);
  });

  it("finds all 10 players via the nickname selector", () => {
    mountRoom();
    const audit = auditFaceitRoom(document);
    expect(audit.nicknames).toEqual(ROSTER);
  });

  it("binds every nickname to its own roster row", () => {
    mountRoom();
    for (const nick of ROSTER) {
      const row = rosterCellForPlayer({ nickname: nick }, document);
      expect(row, `no row for ${nick}`).not.toBeNull();
      // The row must contain this nickname and exactly one (its own).
      const names = Array.from(row!.querySelectorAll('[class*="Nickname__Name"]'));
      expect(names.map((n) => n.textContent?.trim())).toEqual([nick]);
    }
  });

  it("scrapes ELO + level for every player (level via the new SkillIcon <title>)", () => {
    mountRoom();
    const expected: Record<string, { elo: number; level: number }> = {
      Nomad: { elo: 2141, level: 10 },
      QA_Turbine: { elo: 2001, level: 10 },
      node_x7: { elo: 2052, level: 10 },
      "Vector-one": { elo: 2021, level: 10 },
      qwzrtplmnbvx: { elo: 2046, level: 10 },
      PixelKid: { elo: 1801, level: 9 },
      mmmoret: { elo: 2145, level: 10 },
      Zephyr: { elo: 2089, level: 10 },
      ba7cone: { elo: 1900, level: 9 },
      sunflare: { elo: 2175, level: 10 },
    };
    for (const [nick, want] of Object.entries(expected)) {
      const row = rosterCellForPlayer({ nickname: nick }, document)!;
      const entry = scrapeRosterEntry(row, nick);
      expect(entry.elo, `elo ${nick}`).toBe(want.elo);
      expect(entry.level, `level ${nick}`).toBe(want.level);
    }
  });

  it("scrapes avatars for custom-avatar players, skips default-icon players", () => {
    mountRoom();
    // Nomad has a real avatar image…
    const nomad = scrapeRosterEntry(rosterCellForPlayer({ nickname: "Nomad" }, document)!, "Nomad");
    expect(nomad.avatar).toContain("11111111");
    expect(nomad.avatar).toMatch(/faceit-cdn\.net/);
    // …node_x7 renders the default <i> avatar icon (no <img>), so no scrape.
    const lami = scrapeRosterEntry(rosterCellForPlayer({ nickname: "node_x7" }, document)!, "node_x7");
    expect(lami.avatar).toBeUndefined();
    expect(lami.elo).toBe(2052); // …but elo/level still come through
    expect(lami.level).toBe(10);
  });

  it("locates the nickname node to anchor the inline chip beside", () => {
    mountRoom();
    const row = rosterCellForPlayer({ nickname: "sunflare" }, document)!;
    const anchor = nicknameAnchorWithin(row, "sunflare");
    expect(anchor).not.toBeNull();
    expect(anchor!.textContent?.trim()).toBe("sunflare");
  });

  it("the roster rows are link-less DIVs (nickname strategy, not /players/ anchors)", () => {
    mountRoom();
    // The live web-next roster has no profile <a> links, the binder must work
    // off nicknames. Guards against a regression that would only matches links.
    expect(document.querySelectorAll('a[href*="/players/"]').length).toBe(0);
    expect(rosterCellForPlayer({ nickname: "Nomad" }, document)).not.toBeNull();
  });
});

describe("FACEIT room DOM contract — drift is actually caught", () => {
  it("goes red and names the dead selector when the nickname class is renamed", () => {
    // Simulate FACEIT renaming the nickname class prefix.
    mountRoom(FIXTURE.replaceAll("Nickname__Name", "Nickname__Renamed"));
    const audit = auditFaceitRoom(document);
    expect(audit.ok).toBe(false);
    expect(audit.checks.find((c) => c.name === "nickname")?.ok).toBe(false);
    expect(audit.checks.find((c) => c.name === "row-binding")?.ok).toBe(false);
  });

  it("goes red when the roster row class prefix is renamed", () => {
    mountRoom(FIXTURE.replaceAll("ListContentPlayer__", "ListContentRenamed__").replaceAll("StyledListContentPlayer", "StyledRenamed"));
    const audit = auditFaceitRoom(document);
    expect(audit.ok).toBe(false);
    expect(audit.checks.find((c) => c.name === "roster-row")?.ok).toBe(false);
  });

  it("goes red when level moves out of the SkillIcon <title> (the bug this PR fixed)", () => {
    mountRoom(FIXTURE.replaceAll("Skill level", "Rank tier"));
    const audit = auditFaceitRoom(document);
    expect(audit.ok).toBe(false);
    expect(audit.checks.find((c) => c.name === "scrape-level")?.ok).toBe(false);
  });
});

describe("FACEIT URL contract (room + profile parsers)", () => {
  it("parses the captured room URL and locale variants", () => {
    const id = "1-99999999-9999-4999-8999-999999999999";
    expect(parseMatchIdFromUrl(`https://www.faceit.com/ru/cs2/room/${id}`)).toBe(id);
    expect(parseMatchIdFromUrl(`https://www.faceit.com/en/cs2/room/${id}/scoreboard`)).toBe(id);
    expect(parseMatchIdFromUrl("https://www.faceit.com/ru/cs2/rank")).toBeNull();
  });

  it("parses profile nicknames from /players/ URLs", () => {
    expect(parseNicknameFromUrl("https://www.faceit.com/ru/players/Nomad")).toBe("Nomad");
    expect(parseNicknameFromUrl("https://www.faceit.com/en/players/sunflare/stats/cs2")).toBe("sunflare");
    expect(parseNicknameFromUrl("https://www.faceit.com/ru/cs2/room/x")).toBeNull();
  });
});

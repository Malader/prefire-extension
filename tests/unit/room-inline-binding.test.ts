import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  nicknameAnchorWithin,
  nicknameFromPlayersHref,
  rosterCellForAnchor,
  rosterCellForPlayer,
} from "../../src/content/room/room-inline-layer";

describe("nicknameFromPlayersHref", () => {
  it("extracts the nickname from absolute and relative profile links", () => {
    expect(nicknameFromPlayersHref("/ru/players/Nomad")).toBe("Nomad");
    expect(nicknameFromPlayersHref("/en/players/s0v3tX/stats/cs2")).toBe("s0v3tX");
    expect(
      nicknameFromPlayersHref("https://www.faceit.com/ru/players/Quattro7x"),
    ).toBe("Quattro7x");
  });
  it("decodes percent-encoding and ignores query/hash", () => {
    expect(nicknameFromPlayersHref("/players/Name%20Surname?tab=x#y")).toBe("Name Surname");
  });
  it("returns null when there is no /players/ segment", () => {
    expect(nicknameFromPlayersHref("/ru/cs2/room/1-abc")).toBeNull();
    expect(nicknameFromPlayersHref("")).toBeNull();
  });
});

describe("rosterCellForAnchor", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("climbs to the outermost single-player container", () => {
    document.body.innerHTML = `
      <div class="team">
        <div class="card" id="c1"><div class="row"><a href="/players/Nomad">Nomad</a></div></div>
        <div class="card" id="c2"><div class="row"><a href="/players/Other">Other</a></div></div>
      </div>`;
    const anchor = document.querySelector<HTMLElement>('a[href="/players/Nomad"]')!;
    const cell = rosterCellForAnchor(anchor);
    expect(cell.id).toBe("c1");
  });

  it("never returns the <a> itself (avoids nesting the strip in the link)", () => {
    document.body.innerHTML = `
      <div class="multi"><a href="/players/A">A</a><a href="/players/B">B</a></div>`;
    const anchor = document.querySelector<HTMLElement>('a[href="/players/A"]')!;
    const cell = rosterCellForAnchor(anchor);
    expect(cell.tagName).not.toBe("A");
    expect(cell.classList.contains("multi")).toBe(true);
  });
});

describe("rosterCellForPlayer", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("matches a player to their roster cell by nickname (case-insensitive)", () => {
    document.body.innerHTML = `
      <div class="team">
        <div class="card" id="m"><a href="/ru/players/Nomad">Nomad</a></div>
        <div class="card" id="o"><a href="/ru/players/dedTuXoH">dedTuXoH</a></div>
      </div>`;
    const cell = rosterCellForPlayer({ nickname: "nomad" });
    expect(cell?.id).toBe("m");
  });

  it("returns null when the player is not on the page", () => {
    document.body.innerHTML = `<div><a href="/players/Someone">Someone</a></div>`;
    expect(rosterCellForPlayer({ nickname: "Nobody" })).toBeNull();
  });
});

describe("nicknameAnchorWithin", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("returns the FACEIT nickname node inside the row (case-insensitive)", () => {
    document.body.innerHTML = `
      <div class="row" id="r">
        <span class="sc-h Nickname__Name-xyz">Nomad</span>
        <span class="lvl">10</span>
      </div>`;
    const row = document.getElementById("r")!;
    const anchor = nicknameAnchorWithin(row, "nomad");
    expect(anchor?.textContent).toBe("Nomad");
    expect(anchor?.className).toContain("Nickname__Name");
  });

  it("falls back to the player's profile link", () => {
    document.body.innerHTML = `
      <div class="row" id="r"><a href="/ru/players/Nomad/stats">x</a></div>`;
    const row = document.getElementById("r")!;
    const anchor = nicknameAnchorWithin(row, "Nomad");
    expect(anchor?.tagName).toBe("A");
  });

  it("returns null when the nickname is not in the row", () => {
    document.body.innerHTML = `<div class="row" id="r"><span>Someone</span></div>`;
    const row = document.getElementById("r")!;
    expect(nicknameAnchorWithin(row, "Nomad")).toBeNull();
  });
});

//,, FACEIT's own site chrome (header, account menu, popovers, search) must
// never receive an inline strip. Bug report: on a room's scoreboard page there
// is no roster, the user opens their own account menu, and the strip is inserted
// straight into the dropdown, because the /players/ link fallback found their
// own profile link there.,,

const FACEIT_SCOREBOARD_URL =
  "https://www.faceit.com/ru/cs2/room/1-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/scoreboard";

function setPageUrl(url: string): void {
  (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(url);
}

describe("rosterCellForPlayer — the site chrome is never bound", () => {
  const originalUrl = window.location.href;

  beforeEach(() => {
    document.body.innerHTML = "";
  });
  afterEach(() => {
    setPageUrl(originalUrl);
  });

  it("ignores the user's own /players/ link in the account dropdown (a scoreboard page with no roster)", () => {
    setPageUrl(FACEIT_SCOREBOARD_URL);
    document.body.innerHTML = `
      <div id="app">
        <header class="sc-a Header__Wrapper-x1"><button class="sc-b UserMenu__Trigger-x2">avatar</button></header>
        <main><div class="scoreboard">MVP</div></main>
      </div>
      <div class="sc-c DropdownMenu__Content-x3" role="menu">
        <a href="/ru/players/Nomad">Nomad</a>
        <a href="/ru/players/Nomad">Смотреть профиль</a>
        <div>Настройки Аккаунта</div>
      </div>`;
    expect(rosterCellForPlayer({ nickname: "Nomad" })).toBeNull();
  });

  it("on live FACEIT it binds no /players/ links in the main content (the live roster has no links, so such a link is always another surface)", () => {
    setPageUrl(FACEIT_SCOREBOARD_URL);
    document.body.innerHTML = `
      <main>
        <div class="MatchScoreboard__Row-x4"><a href="/ru/players/Nomad">Nomad</a></div>
      </main>`;
    expect(rosterCellForPlayer({ nickname: "Nomad" })).toBeNull();
  });

  it("a real FACEIT roster row still binds while the dropdown is open", () => {
    setPageUrl(FACEIT_SCOREBOARD_URL);
    document.body.innerHTML = `
      <div class="sc-r ListContentPlayer__Holder-x5" id="row">
        <div class="ListContentPlayer__Body-x6"><span class="sc-n Nickname__Name-x7">Nomad</span></div>
      </div>
      <div class="DropdownMenu__Content-x8" role="menu"><a href="/ru/players/Nomad">Nomad</a></div>`;
    expect(rosterCellForPlayer({ nickname: "Nomad" })?.id).toBe("row");
  });

  it("rejects a Nickname__Name inside the chrome (a mini-profile in a popover), even with a row class nearby", () => {
    setPageUrl(FACEIT_SCOREBOARD_URL);
    document.body.innerHTML = `
      <div class="sc-p Popover__Content-x9">
        <div class="ListContentPlayer__Holder-xa"><span class="Nickname__Name-xb">Nomad</span></div>
      </div>`;
    expect(rosterCellForPlayer({ nickname: "Nomad" })).toBeNull();
  });

  it("off FACEIT it skips links in the header, nav and menus, but binds ordinary content", () => {
    document.body.innerHTML = `
      <header><a href="/players/Nomad">Nomad</a></header>
      <nav><a href="/players/Nomad">Nomad</a></nav>
      <div role="menu"><a href="/players/Nomad">Nomad</a></div>
      <div class="card" id="legit"><a href="/players/Nomad">Nomad</a></div>`;
    expect(rosterCellForPlayer({ nickname: "Nomad" })?.id).toBe("legit");
  });

  it("off FACEIT it returns null when the only match is inside the chrome", () => {
    document.body.innerHTML = `<header><a href="/players/Nomad">Nomad</a></header>`;
    expect(rosterCellForPlayer({ nickname: "Nomad" })).toBeNull();
  });
});

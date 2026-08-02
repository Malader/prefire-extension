import { beforeEach, describe, expect, it } from "vitest";
import {
  mountRoomInline,
  clearRoomInline,
  type InlinePlayer,
} from "../../src/content/room/room-inline";
import { nicknameAnchorWithin } from "../../src/content/room/room-inline-layer";
import { INLINE_ATTR } from "../../src/content/shared/injected-attrs";

const STRIP = `[${INLINE_ATTR}]`;

function player(over: Partial<InlinePlayer> = {}): InlinePlayer {
  return {
    player_id: "pid-1",
    nickname: "Nomad",
    faction: "faction1",
    kd: 1.27,
    winrate: 51,
    recent: ["1", "0", "1"],
    scout: { agg: 0.24, hasData: true },
    ...over,
  };
}

function card(): HTMLElement {
  document.body.innerHTML = `
    <div class="card" id="card">
      <span class="sc-a Nickname__Name-x">Nomad</span>
      <span class="lvl">10</span>
    </div>`;
  return document.getElementById("card")!;
}

function stripText(root: HTMLElement): string {
  const host = root.querySelector<HTMLElement>(STRIP)!;
  return host.shadowRoot?.querySelector(".il")?.textContent ?? "";
}

describe("mountRoomInline", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    clearRoomInline();
  });

  it("inserts the chip right after the nickname, not at the card root", () => {
    const root = card();
    const n = mountRoomInline([player()], {
      getRow: () => root,
      getAnchor: (_p, row) => nicknameAnchorWithin(row, "Nomad"),
      onDetails: () => {},
    });
    expect(n).toBe(1);
    const nick = root.querySelector<HTMLElement>('[class*="Nickname__Name"]')!;
    expect(nick.nextElementSibling?.getAttribute(INLINE_ATTR)).toBe("1");
    // ...and therefore NOT the last child of the card root.
    expect(root.lastElementChild?.getAttribute(INLINE_ATTR)).not.toBe("1");
  });

  it("does not duplicate FACEIT stats — no K/D or WR, only our scout + details", () => {
    const root = card();
    mountRoomInline([player()], { getRow: () => root, onDetails: () => {} });
    const text = stripText(root);
    expect(text).not.toContain("K/D");
    expect(text).not.toContain("WR");
    expect(text).toContain("24%");
    expect(text).toContain("Подробнее");
  });

  it("marks players without demo data as 'нет данных'", () => {
    const root = card();
    mountRoomInline([player({ scout: { agg: null, hasData: false } })], {
      getRow: () => root,
      onDetails: () => {},
    });
    expect(stripText(root)).toContain("нет данных");
  });

  it("shows 'собирается' (not 'нет данных') while a building profile parses", () => {
    const root = card();
    mountRoomInline(
      [player({ scout: { agg: null, hasData: false, status: "building", pending: 4 } })],
      { getRow: () => root, onDetails: () => {} },
    );
    const text = stripText(root);
    expect(text).toContain("собирается");
    expect(text).not.toContain("нет данных");
  });

  it("keeps 'нет данных' only for a genuinely empty profile", () => {
    const root = card();
    mountRoomInline(
      [player({ scout: { agg: null, hasData: false, status: "empty", pending: null } })],
      { getRow: () => root, onDetails: () => {} },
    );
    expect(stripText(root)).toContain("нет данных");
  });

  it("is idempotent — repeated mounts do not stack strips", () => {
    const root = card();
    const cfg = { getRow: () => root, onDetails: () => {} };
    expect(mountRoomInline([player()], cfg)).toBe(1);
    expect(mountRoomInline([player()], cfg)).toBe(0);
    expect(root.querySelectorAll(STRIP).length).toBe(1);
  });

  it("falls back to appending when no anchor is provided", () => {
    const root = card();
    mountRoomInline([player()], { getRow: () => root, onDetails: () => {} });
    expect(root.lastElementChild?.getAttribute(INLINE_ATTR)).toBe("1");
  });
});

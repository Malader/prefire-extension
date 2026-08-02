import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  findPickedMap,
  mountPositionPicker,
  type PositionPickerHandle,
} from "../../src/content/room/position-picker";
import { normalizePickerMapKey, PICKER_MAPS } from "../../src/shared/picker-maps";

// Quick position picker: once a map is chosen, the message saved for it goes to
// the TEAM chat, once per match. The DOM of the chosen map's card and of the two
// chat sections is emulated with the same class shapes as the live page.

// ── chrome.storage.local stub (the once-per-match guard lives there) ──
let store: Record<string, unknown> = {};
beforeEach(() => {
  store = {};
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: store[key] })),
        set: vi.fn(async (obj: Record<string, unknown>) => {
          Object.assign(store, obj);
        }),
      },
    },
  });
});

let handle: PositionPickerHandle | null = null;

afterEach(() => {
  handle?.destroy();
  handle = null;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

/** The card of the CHOSEN map, as FACEIT renders it after the veto:
 *  matchPreference plus a votables image inside a ready container. */
function injectPickedCard(mapLabel: string): HTMLElement {
  const ready = document.createElement("div");
  ready.className = "Ready__Container-sc-x";
  ready.innerHTML =
    `<div data-testid="matchPreference">` +
    `<img src="https://cdn.faceit.com/votables/de_map.jpg">` +
    `<div class="middleSlot-x">${mapLabel}</div></div>`;
  document.body.appendChild(ready);
  return ready;
}

/** The room's pair of chat sections, as on the live page: each has a
 *  ChatSection__Header with its name, and Collapse means the section is
 *  collapsed. By default the general one is collapsed and the team one is
 *  expanded. */
function injectChats(
  opts: { teamCollapsed?: boolean; generalCollapsed?: boolean; headers?: boolean } = {},
): { team: HTMLTextAreaElement; general: HTMLTextAreaElement } {
  const { teamCollapsed = false, generalCollapsed = true, headers = true } = opts;
  const wrap = document.createElement("div");
  wrap.innerHTML =
    `<div class="ChatSection__Container-a">` +
    (headers ? `<div class="ChatSection__Header-a">Чат комнаты</div>` : "") +
    (generalCollapsed ? `<div class="ChatSection__Collapse-a"></div>` : "") +
    `<textarea></textarea></div>` +
    `<div class="ChatSection__Container-b">` +
    (headers ? `<div class="ChatSection__Header-b">Командный чат</div>` : "") +
    (teamCollapsed ? `<div class="ChatSection__Collapse-b"></div>` : "") +
    `<textarea></textarea></div>`;
  document.body.appendChild(wrap);
  return {
    general: wrap.querySelector<HTMLTextAreaElement>(
      '[class*="ChatSection__Container-a"] textarea',
    )!,
    team: wrap.querySelector<HTMLTextAreaElement>(
      '[class*="ChatSection__Container-b"] textarea',
    )!,
  };
}

async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(3500); // the safety-net scan interval
  await vi.advanceTimersByTimeAsync(0);
}

describe("picker-maps — map name canonicalisation", () => {
  it("reduces a label, a short name or a className to the canonical key", () => {
    expect(normalizePickerMapKey("Dust II")).toBe("de_dust2");
    expect(normalizePickerMapKey("dust2")).toBe("de_dust2");
    expect(normalizePickerMapKey("DE_MIRAGE")).toBe("de_mirage");
    expect(normalizePickerMapKey("  Mirage  ")).toBe("de_mirage");
    expect(normalizePickerMapKey("Не карта")).toBeNull();
    expect(normalizePickerMapKey("")).toBeNull();
    // An arbitrary de_* does NOT get past the canonical list.
    expect(normalizePickerMapKey("de_notamap")).toBeNull();
  });

  it("the picker pool holds 10 maps", () => {
    expect(PICKER_MAPS.map((m) => m.label)).toEqual([
      "Ancient", "Anubis", "Cache", "Dust II", "Inferno",
      "Mirage", "Nuke", "Overpass", "Train", "Vertigo",
    ]);
  });
});

describe("findPickedMap — detecting the chosen map", () => {
  it("exactly one votable card in a ready container → the canonical key", () => {
    injectPickedCard("Mirage");
    expect(findPickedMap(document)).toBe("de_mirage");
  });

  it("several different maps (the veto is still running) → null", () => {
    injectPickedCard("Mirage");
    injectPickedCard("Dust II");
    expect(findPickedMap(document)).toBeNull();
  });

  it("a card with no votable image, or outside a ready container, does not count", () => {
    document.body.innerHTML =
      `<div class="Ready__Container-x"><div data-testid="matchPreference">` +
      `<div class="middleSlot-x">Mirage</div></div></div>` +
      `<div data-testid="matchPreference"><img src="/votables/x.jpg">` +
      `<div class="middleSlot-x">Nuke</div></div>`;
    expect(findPickedMap(document)).toBeNull();
  });

  it("a hidden ready container is ignored", () => {
    const ready = injectPickedCard("Mirage");
    ready.style.display = "none";
    expect(findPickedMap(document)).toBeNull();
  });

  it("an UNRECOGNISED name on a visible card is an ambiguity, so null", () => {
    // "One recognised" while a second card is visible does not mean "chosen":
    // the veto may still be running, with the second map simply not in the pool
    // or not yet drawn.
    injectPickedCard("Mirage");
    injectPickedCard("Office");
    expect(findPickedMap(document)).toBeNull();
  });
});

describe("mountPositionPicker — auto-send once a map is chosen", () => {
  it("sends the chosen map's saved message to the TEAM chat, once", async () => {
    vi.useFakeTimers();
    const { team: teamTa } = injectChats();
    injectPickedCard("Mirage");
    handle = mountPositionPicker({
      matchId: "1-m",
      messages: { de_mirage: "мид мой" },
    });
    await flush();
    expect(teamTa.value).toBe("мид мой");
    expect(store["prefire.pickerSent.v1"]).toEqual(["1-m:de_mirage:мид мой"]);

    // Repeat ticks send nothing more (the textarea is cleared, as FACEIT does
    // after a send: a new value would mean a repeat send).
    teamTa.value = "";
    await flush();
    await flush();
    expect(teamTa.value).toBe("");
  });

  it("the guard survives a reload: the key is already in storage, so nothing is sent", async () => {
    vi.useFakeTimers();
    store["prefire.pickerSent.v1"] = ["1-m:de_mirage:мид мой"];
    const { team: teamTa } = injectChats();
    injectPickedCard("Mirage");
    handle = mountPositionPicker({ matchId: "1-m", messages: { de_mirage: "мид мой" } });
    await flush();
    expect(teamTa.value).toBe("");
  });

  it("an empty or unknown message for the map is skipped without recording the guard", async () => {
    vi.useFakeTimers();
    const { team: teamTa } = injectChats();
    injectPickedCard("Mirage");
    handle = mountPositionPicker({ matchId: "1-m", messages: { de_nuke: "б чист" } });
    await flush();
    expect(teamTa.value).toBe("");
    expect(store["prefire.pickerSent.v1"]).toBeUndefined();
  });

  it("team chat COLLAPSED and general expanded sends nowhere (wrong-recipient protection)", async () => {
    vi.useFakeTimers();
    const { team, general } = injectChats({ teamCollapsed: true, generalCollapsed: false });
    injectPickedCard("Mirage");
    handle = mountPositionPicker({ matchId: "1-m", messages: { de_mirage: "мид мой" } });
    await flush();
    // A callout in the general chat is VISIBLE to the opponents, and the old
    // collapse heuristic would have sent it exactly there. Now: nowhere, the
    // guard stays empty, and it retries later.
    expect(general.value).toBe("");
    expect(team.value).toBe("");
    expect(store["prefire.pickerSent.v1"]).toBeUndefined();
  });

  it("with BOTH expanded it sends to the team chat, identified by its heading", async () => {
    vi.useFakeTimers();
    const { team, general } = injectChats({ generalCollapsed: false });
    injectPickedCard("Mirage");
    handle = mountPositionPicker({ matchId: "1-m", messages: { de_mirage: "мид мой" } });
    await flush();
    expect(team.value).toBe("мид мой");
    expect(general.value).toBe("");
  });

  it("with no headings (an unfamiliar locale) the team chat is the second section", async () => {
    vi.useFakeTimers();
    const { team, general } = injectChats({ headers: false, generalCollapsed: false });
    injectPickedCard("Mirage");
    handle = mountPositionPicker({ matchId: "1-m", messages: { de_mirage: "мид мой" } });
    await flush();
    expect(team.value).toBe("мид мой");
    expect(general.value).toBe("");
  });

  it("chat not found (one section): the guard is NOT recorded and a later retry sends", async () => {
    vi.useFakeTimers();
    injectPickedCard("Mirage");
    handle = mountPositionPicker({ matchId: "1-m", messages: { de_mirage: "мид мой" } });
    await flush();
    expect(store["prefire.pickerSent.v1"]).toBeUndefined();

    const { team: teamTa } = injectChats(); // the team chat appeared later
    await flush();
    expect(teamTa.value).toBe("мид мой");
    expect(store["prefire.pickerSent.v1"]).toEqual(["1-m:de_mirage:мид мой"]);
  });

  it("the LRU guard is bounded to 10 keys (newest first)", async () => {
    vi.useFakeTimers();
    store["prefire.pickerSent.v1"] = Array.from({ length: 10 }, (_, i) => `old-${i}`);
    injectChats();
    injectPickedCard("Mirage");
    handle = mountPositionPicker({ matchId: "1-m", messages: { de_mirage: "го" } });
    await flush();
    const keys = store["prefire.pickerSent.v1"] as string[];
    expect(keys).toHaveLength(10);
    expect(keys[0]).toBe("1-m:de_mirage:го");
    expect(keys).not.toContain("old-9");
  });

  it("does NOT overwrite what the player is already typing in chat", async () => {
    vi.useFakeTimers();
    const { team } = injectChats();
    team.value = "не рашьте б, я дам смок";
    injectPickedCard("Mirage");
    handle = mountPositionPicker({ matchId: "1-m", messages: { de_mirage: "мид мой" } });
    await flush();
    // The player's draft is intact, the callout was not sent, and the guard is
    // empty, so it will try again later.
    expect(team.value).toBe("не рашьте б, я дам смок");
    expect(store["prefire.pickerSent.v1"]).toBeUndefined();

    // The player sent their own message, the field is free, and the callout goes.
    team.value = "";
    await flush();
    expect(team.value).toBe("мид мой");
    expect(store["prefire.pickerSent.v1"]).toEqual(["1-m:de_mirage:мид мой"]);
  });

  it("a page that already belongs to another room sends nothing there", async () => {
    vi.useFakeTimers();
    const { team } = injectChats();
    injectPickedCard("Mirage");
    // The URL is room B while the mount was for room A: teardown has not run
    // yet. (Parsing a room requires the faceit.com host, so the whole URL is
    // replaced.)
    const url = "https://www.faceit.com/ru/cs2/room/1-other";
    vi.spyOn(window, "location", "get").mockReturnValue({
      href: url,
      toString: () => url,
    } as unknown as Location);
    handle = mountPositionPicker({ matchId: "1-m", messages: { de_mirage: "мид мой" } });
    await flush();
    expect(team.value).toBe("");
    expect(store["prefire.pickerSent.v1"]).toBeUndefined();
    vi.restoreAllMocks();
  });

  it("the key is written BEFORE sending (two-tab protection) and withdrawn on failure", async () => {
    vi.useFakeTimers();
    // The chat exists but the textarea is disabled, so the send will not happen.
    const { team } = injectChats();
    team.disabled = true;
    injectPickedCard("Mirage");
    handle = mountPositionPicker({ matchId: "1-m", messages: { de_mirage: "мид мой" } });
    await flush();
    // The claim is withdrawn: the next pass, once chat works, will send.
    expect(store["prefire.pickerSent.v1"] ?? []).toEqual([]);
    team.disabled = false;
    await flush();
    expect(team.value).toBe("мид мой");
    expect(store["prefire.pickerSent.v1"]).toEqual(["1-m:de_mirage:мид мой"]);
  });

  it("destroy() stops the observation", async () => {
    vi.useFakeTimers();
    handle = mountPositionPicker({ matchId: "1-m", messages: { de_mirage: "мид" } });
    handle.destroy();
    handle = null;
    const { team: teamTa } = injectChats();
    injectPickedCard("Mirage");
    await flush();
    expect(teamTa.value).toBe("");
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The five room toggles (stats, have-we-met, team ELO, auto-copy IP, position
// picker) live INSIDE the room UI, which is gated by the scout auto-show. When
// auto-show is off their rows are dimmed, and they have to be dimmed FOR REAL:
// `.is-disabled` only affects pointer-events, and `.switch` stays a real
// <button>, so without `disabled` an inactive row could still be reached with
// Tab and toggled with Space.

const OPTIONS_HTML = readFileSync(
  join(process.cwd(), "src/options/options.html"),
  "utf8",
);

const ROOM_EXTRAS = [
  "room-stats",
  "have-we-met",
  "team-elo",
  "auto-copy-ip",
  "region-flag",
  "map-predictor",
  "position-picker",
] as const;

interface SentMessage {
  kind: string;
  settings?: Record<string, unknown>;
}

let sent: SentMessage[] = [];
let storedSettings: Record<string, unknown>;

function mountOptionsDom(): void {
  const body = /<body>([\s\S]*)<\/body>/.exec(OPTIONS_HTML)?.[1] ?? "";
  document.body.innerHTML = body
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<link[^>]*>/g, "");
}

function setupChrome(): void {
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      id: "test-extension",
      getManifest: () => ({
        version: "0.0.0-test",
        update_url: "https://example.test/crx",
      }),
      sendMessage: vi.fn(async (req: SentMessage) => {
        sent.push(req);
        if (req.kind === "get_settings") return { ok: true, data: { ...storedSettings } };
        if (req.kind === "set_settings") {
          Object.assign(storedSettings, req.settings);
          return { ok: true, data: { ...storedSettings } };
        }
        if (req.kind === "get_online") return { ok: true, data: null };
        return { ok: true, data: undefined };
      }),
    },
    storage: {
      local: { get: vi.fn(async () => ({})), set: vi.fn(async () => undefined) },
    },
  };
}

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

async function importOptionsPage(): Promise<void> {
  window.location.hash = "#popup";
  vi.resetModules();
  await import("../../src/options/options");
  await tick();
}

function switchFor(name: string): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>(`.switch[data-setting="${name}"]`)!;
}

beforeEach(() => {
  sent = [];
  storedSettings = {
    extensionEnabled: true,
    backendUrl: "https://backend.test",
    roomScoutEnabled: true,
    roomStatsEnabled: true,
    haveWeMetEnabled: true,
    teamEloEnabled: true,
    autoCopyIpEnabled: true,
    regionFlagEnabled: true,
    mapPredictorEnabled: true,
    positionPickerEnabled: true,
    positionMapMessages: { de_mirage: "мид мой" },
  };
  setupChrome();
  mountOptionsDom();
});

afterEach(() => {
  delete (globalThis as unknown as { chrome?: unknown }).chrome;
  document.body.innerHTML = "";
});

describe("options — the room toggles under the scout auto-show", () => {
  it("each of the five has a control in the markup and hydrates from the settings", async () => {
    storedSettings.teamEloEnabled = false;
    await importOptionsPage();
    for (const name of ROOM_EXTRAS) {
      expect(switchFor(name), `нет контрола для ${name}`).not.toBeNull();
    }
    expect(switchFor("team-elo").classList.contains("is-on")).toBe(false);
    expect(switchFor("room-stats").classList.contains("is-on")).toBe(true);
  });

  it("a click writes the typed key through set_settings", async () => {
    await importOptionsPage();
    switchFor("auto-copy-ip").click();
    await tick();
    expect(sent).toContainEqual({
      kind: "set_settings",
      settings: { autoCopyIpEnabled: false },
    });
  });

  it("with auto-show off the rows are not just dimmed but UNREACHABLE by keyboard", async () => {
    storedSettings.roomScoutEnabled = false;
    await importOptionsPage();
    for (const name of ROOM_EXTRAS) {
      const sw = switchFor(name);
      expect(sw.closest(".setting-row")!.classList.contains("is-disabled")).toBe(true);
      // Without this, Tab plus Space toggled a setting in an "inactive" row.
      expect(sw.disabled, `${name} остался фокусируемым`).toBe(true);
    }
    for (const input of document.querySelectorAll<HTMLInputElement>(
      "#map-messages-list input",
    )) {
      expect(input.disabled).toBe(true);
    }
  });

  it("turning auto-show back on returns the toggles to service", async () => {
    storedSettings.roomScoutEnabled = false;
    await importOptionsPage();
    expect(switchFor("room-stats").disabled).toBe(true);

    switchFor("match-enabled").click();
    await tick();
    for (const name of ROOM_EXTRAS) {
      expect(switchFor(name).disabled, `${name} не ожил`).toBe(false);
    }
  });

  it("picker messages: one field per map, hydrated and saved", async () => {
    await importOptionsPage();
    const inputs = document.querySelectorAll<HTMLInputElement>(
      "#map-messages-list input",
    );
    expect(inputs).toHaveLength(10);
    // Maps with no cover (FACEIT removed them from the pool) show no card, since
    // an empty tile would read as broken, but the field stays in the DOM and
    // keeps its message until the map returns.
    const artless = [...document.querySelectorAll("#map-messages-list .map-card")].filter(
      (c) => c.classList.contains("is-artless"),
    );
    expect(artless.length).toBeGreaterThan(0);
    for (const card of artless) {
      expect(card.querySelector(".map-thumb")!.classList.contains("has-art")).toBe(false);
      expect(card.querySelector("input")).not.toBeNull();
    }
    // Maps that do have a cover show their card.
    const shown = document.querySelector<HTMLElement>(
      '#map-messages-list input[data-map="de_mirage"]',
    )!.closest(".map-card")!;
    expect(shown.classList.contains("is-artless")).toBe(false);
    const mirage = document.querySelector<HTMLInputElement>(
      '#map-messages-list input[data-map="de_mirage"]',
    )!;
    expect(mirage.value).toBe("мид мой");

    const dust = document.querySelector<HTMLInputElement>(
      '#map-messages-list input[data-map="de_dust2"]',
    )!;
    dust.value = "  б длина  ";
    dust.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();
    expect(sent).toContainEqual({
      kind: "set_settings",
      settings: {
        positionMapMessages: { de_mirage: "мид мой", de_dust2: "б длина" },
      },
    });
  });
});

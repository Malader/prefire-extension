import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Options page, "Player profile" and "Match room" sections. Every control
// here must persist through the TYPED settings (set_settings), because content
// scripts read those keys: the old options-page-only ui-settings bag was never
// read by anything (the reported "toggle off but overlay still mounts" bug).
// Also pins the removal of the «Low confidence warning» toggle: the warning is
// always on now, the control is gone.

const OPTIONS_HTML = readFileSync(
  join(process.cwd(), "src/options/options.html"),
  "utf8",
);

function mountOptionsDom(): void {
  const body = /<body>([\s\S]*)<\/body>/.exec(OPTIONS_HTML)?.[1] ?? "";
  document.body.innerHTML = body
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<link[^>]*>/g, "");
}

interface SentMessage {
  kind: string;
  settings?: Record<string, unknown>;
}

let sent: SentMessage[] = [];
let storedSettings: Record<string, unknown>;
let storageSet: ReturnType<typeof vi.fn>;

function setupChrome(): void {
  storageSet = vi.fn(async () => undefined);
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      id: "test-extension",
      getManifest: () => ({ version: "0.0.0-test", update_url: "https://example.test/crx" }),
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
      local: {
        get: vi.fn(async () => ({})),
        set: storageSet,
      },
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

function bodyText(node: Node): string {
  // happy-dom's TreeWalker(SHOW_TEXT) returns nothing, walk childNodes.
  let out = "";
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) out += child.textContent ?? "";
    else out += bodyText(child);
  }
  return out;
}

describe("options page — Player profile & Match room sections (typed settings)", () => {
  beforeEach(() => {
    sent = [];
    storedSettings = {
      extensionEnabled: true,
      backendUrl: "https://backend.test",
      autoAcceptMatch: true,
      autoAcceptDelaySeconds: 3,
      profileOverlayEnabled: true,
      profileDefaultState: "sidebar",
      profileDefaultSide: "both",
      roomScoutEnabled: true,
    };
    setupChrome();
    mountOptionsDom();
  });

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
    document.body.innerHTML = "";
  });

  it("profile overlay toggle writes profileOverlayEnabled via set_settings", async () => {
    await importOptionsPage();
    const toggle = document.querySelector<HTMLButtonElement>(
      '.switch[data-setting="profile-enabled"]',
    )!;
    expect(toggle.classList.contains("is-on")).toBe(true);

    toggle.click();
    await tick();
    expect(sent).toContainEqual({
      kind: "set_settings",
      settings: { profileOverlayEnabled: false },
    });
    // Nothing may fall back into the dead ui-settings bag.
    expect(storageSet).not.toHaveBeenCalled();
  });

  it("profile overlay toggle hydrates OFF from the typed settings", async () => {
    storedSettings.profileOverlayEnabled = false;
    await importOptionsPage();
    const toggle = document.querySelector<HTMLButtonElement>(
      '.switch[data-setting="profile-enabled"]',
    )!;
    expect(toggle.classList.contains("is-on")).toBe(false);
  });

  it("default-state segmented control writes profileDefaultState and hydrates", async () => {
    storedSettings.profileDefaultState = "hidden";
    await importOptionsPage();
    const grp = document.querySelector<HTMLDivElement>('.seg-radio[data-setting="default-state"]')!;
    const on = grp.querySelector<HTMLButtonElement>("button.is-on")!;
    expect(on.dataset.value).toBe("hidden"); // hydrated from typed settings

    const chipBtn = grp.querySelector<HTMLButtonElement>('button[data-value="chip"]')!;
    chipBtn.click();
    await tick();
    expect(sent).toContainEqual({
      kind: "set_settings",
      settings: { profileDefaultState: "chip" },
    });
    expect(chipBtn.classList.contains("is-on")).toBe(true);
    expect(storageSet).not.toHaveBeenCalled();
  });

  it("default-side segmented control writes profileDefaultSide and hydrates", async () => {
    storedSettings.profileDefaultSide = "ct";
    await importOptionsPage();
    const grp = document.querySelector<HTMLDivElement>('.seg-radio[data-setting="default-side"]')!;
    expect(grp.querySelector<HTMLButtonElement>("button.is-on")!.dataset.value).toBe("ct");

    grp.querySelector<HTMLButtonElement>('button[data-value="t"]')!.click();
    await tick();
    expect(sent).toContainEqual({
      kind: "set_settings",
      settings: { profileDefaultSide: "t" },
    });
  });

  it("match room scout toggle is live (not coming-soon) and writes roomScoutEnabled", async () => {
    await importOptionsPage();
    const toggle = document.querySelector<HTMLButtonElement>(
      '.switch[data-setting="match-enabled"]',
    )!;
    expect(toggle.disabled).toBe(false);
    expect(toggle.classList.contains("is-on")).toBe(true);

    toggle.click();
    await tick();
    expect(sent).toContainEqual({
      kind: "set_settings",
      settings: { roomScoutEnabled: false },
    });
  });

  it("match room scout toggle hydrates OFF from the typed settings", async () => {
    storedSettings.roomScoutEnabled = false;
    await importOptionsPage();
    const toggle = document.querySelector<HTMLButtonElement>(
      '.switch[data-setting="match-enabled"]',
    )!;
    expect(toggle.classList.contains("is-on")).toBe(false);
  });

  it("the coming-soon rows (team focus / heatmap mode) are gone from the page", async () => {
    await importOptionsPage();
    // The rows were removed entirely before release: there are no dead controls
    // left in the form.
    for (const setting of ["default-team", "default-heat"]) {
      expect(document.querySelector(`.seg-radio[data-setting="${setting}"]`)).toBeNull();
    }
    const text = bodyText(document.body);
    expect(text).not.toContain("Default team focus");
    expect(text).not.toContain("Default heatmap mode");
    expect(text).not.toContain("будут добавлены в следующем апдейте");
  });

  it("the «Low confidence warning» toggle is gone (warning is always on now)", async () => {
    await importOptionsPage();
    expect(document.querySelector('[data-setting="low-conf-warn"]')).toBeNull();
    expect(bodyText(document.body)).not.toContain("Low confidence warning");
  });
});

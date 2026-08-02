import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Options page (also framed as the toolbar popup and the in-page settings
// drawer): the master kill-switch must render prominently ABOVE the sections,
// reflect the persisted setting, and write extensionEnabled through the typed
// set_settings message when clicked.

// Vitest runs with the project root as cwd (vite.config.ts lives there).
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

function setupChrome(): void {
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      // Live context (an orphaned script has no runtime.id).
      id: "test-extension",
      // update_url present → "store install" → the dev zone stays hidden and
      // load() never pings the backend.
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
        set: vi.fn(async () => undefined),
      },
    },
  };
}

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

async function importOptionsPage(): Promise<void> {
  // `#popup` keeps the embedded-drawer branch (ResizeObserver + postMessage)
  // out of the test, same as when the toolbar popup frames the page.
  window.location.hash = "#popup";
  vi.resetModules();
  await import("../../src/options/options");
  await tick(); // let load() finish (get_settings round-trip)
}

describe("options page — master kill-switch toggle", () => {
  beforeEach(() => {
    sent = [];
    storedSettings = {
      extensionEnabled: true,
      backendUrl: "https://backend.test",
      autoAcceptMatch: true,
    };
    setupChrome();
    mountOptionsDom();
  });

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
    document.body.innerHTML = "";
  });

  it("renders prominently above all sections with the Russian label, ON by default", async () => {
    await importOptionsPage();
    const main = document.querySelector(".opt-main")!;
    const row = document.querySelector<HTMLElement>("#master-row")!;
    expect(row).not.toBeNull();
    expect(main.firstElementChild).toBe(row); // the very top of the settings pane
    expect(row.querySelector(".setting-title")!.textContent).toBe("Расширение включено");
    expect(row.querySelector(".setting-desc")!.textContent).toContain(
      "Главный выключатель Prefire",
    );
    const toggle = document.querySelector<HTMLButtonElement>("#extension-enabled-toggle")!;
    expect(toggle.classList.contains("is-on")).toBe(true);
    expect(document.body.classList.contains("pf-ext-off")).toBe(false);
  });

  it("click writes extensionEnabled:false via set_settings and shows the off state", async () => {
    await importOptionsPage();
    const toggle = document.querySelector<HTMLButtonElement>("#extension-enabled-toggle")!;

    toggle.click();
    await tick();
    expect(sent).toContainEqual({
      kind: "set_settings",
      settings: { extensionEnabled: false },
    });
    expect(toggle.classList.contains("is-on")).toBe(false);
    expect(document.querySelector("#master-row")!.classList.contains("is-off")).toBe(true);
    expect(document.body.classList.contains("pf-ext-off")).toBe(true);

    toggle.click();
    await tick();
    expect(sent).toContainEqual({
      kind: "set_settings",
      settings: { extensionEnabled: true },
    });
    expect(toggle.classList.contains("is-on")).toBe(true);
    expect(document.body.classList.contains("pf-ext-off")).toBe(false);
  });

  it("hydrates the OFF state from stored settings on load", async () => {
    storedSettings.extensionEnabled = false;
    await importOptionsPage();
    const toggle = document.querySelector<HTMLButtonElement>("#extension-enabled-toggle")!;
    expect(toggle.classList.contains("is-on")).toBe(false);
    expect(document.body.classList.contains("pf-ext-off")).toBe(true);
  });
});

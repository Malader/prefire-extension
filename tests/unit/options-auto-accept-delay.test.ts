import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Options page: the auto-accept delay dropdown sits next to the auto-accept
// toggle in the same two-column setting-row rhythm, renders the full
// «Сразу» / «1 сек» … «10 сек» option list, reflects the stored
// autoAcceptDelaySeconds, persists through the typed set_settings path, and
// goes inert while auto-accept itself is off.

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
  window.location.hash = "#popup";
  vi.resetModules();
  await import("../../src/options/options");
  await tick();
}

function delaySelect(): HTMLSelectElement {
  return document.querySelector<HTMLSelectElement>("#auto-accept-delay")!;
}

function selectedLabel(): string {
  const sel = delaySelect();
  const opt = Array.from(sel.querySelectorAll("option")).find((o) => o.value === sel.value);
  return opt?.textContent ?? "";
}

describe("options page — auto-accept delay dropdown", () => {
  beforeEach(() => {
    sent = [];
    storedSettings = {
      extensionEnabled: true,
      backendUrl: "https://backend.test",
      autoAcceptMatch: true,
      autoAcceptDelaySeconds: 7,
    };
    setupChrome();
    mountOptionsDom();
  });

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
    document.body.innerHTML = "";
  });

  it("renders a <select> with the 11 delay options (0–10) in the Matchmaking section", async () => {
    await importOptionsPage();
    const row = document.querySelector<HTMLElement>("#auto-accept-delay-row")!;
    expect(row).not.toBeNull();
    expect(row.closest('.opt-section[data-section="matchmaking"]')).not.toBeNull();
    // Same two-column rhythm as the toggle rows: meta on the left, the control
    // as a direct child of the row on the right.
    expect(row.querySelector(".setting-meta .setting-title")!.textContent).toBe(
      "Задержка перед принятием",
    );
    const sel = delaySelect();
    expect(sel.parentElement).toBe(row);
    // Labelled for a11y via the visible row title.
    expect(sel.getAttribute("aria-labelledby")).toBe("auto-accept-delay-title");
    expect(document.getElementById("auto-accept-delay-title")!.textContent).toBe(
      "Задержка перед принятием",
    );

    const options = Array.from(sel.querySelectorAll("option"));
    expect(options.map((o) => o.value)).toEqual(
      ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
    );
    expect(options.map((o) => o.textContent)).toEqual([
      "Сразу",
      "1 сек",
      "2 сек",
      "3 сек",
      "4 сек",
      "5 сек",
      "6 сек",
      "7 сек",
      "8 сек",
      "9 сек",
      "10 сек",
    ]);
  });

  it("reflects the stored value and stays active while auto-accept is on", async () => {
    await importOptionsPage();
    const row = document.querySelector<HTMLElement>("#auto-accept-delay-row")!;
    expect(delaySelect().value).toBe("7");
    expect(selectedLabel()).toBe("7 сек");
    expect(delaySelect().disabled).toBe(false);
    expect(row.classList.contains("is-disabled")).toBe(false);
  });

  it("shows «Сразу» for the stored value 0", async () => {
    storedSettings.autoAcceptDelaySeconds = 0;
    await importOptionsPage();
    expect(delaySelect().value).toBe("0");
    expect(selectedLabel()).toBe("Сразу");
  });

  it("persists the picked option via typed set_settings on change", async () => {
    await importOptionsPage();

    delaySelect().value = "4";
    delaySelect().dispatchEvent(new Event("change"));
    await tick();
    expect(sent).toContainEqual({
      kind: "set_settings",
      settings: { autoAcceptDelaySeconds: 4 },
    });

    delaySelect().value = "0";
    delaySelect().dispatchEvent(new Event("change"));
    await tick();
    expect(sent).toContainEqual({
      kind: "set_settings",
      settings: { autoAcceptDelaySeconds: 0 },
    });
  });

  it("is inert while auto-accept is OFF and comes back when it is toggled ON", async () => {
    storedSettings.autoAcceptMatch = false;
    await importOptionsPage();

    const row = document.querySelector<HTMLElement>("#auto-accept-delay-row")!;
    expect(row.classList.contains("is-disabled")).toBe(true);
    expect(delaySelect().disabled).toBe(true);

    const toggle = document.querySelector<HTMLButtonElement>(
      '.switch[data-setting="auto-accept-match"]',
    )!;
    toggle.click();
    await tick();
    expect(row.classList.contains("is-disabled")).toBe(false);
    expect(delaySelect().disabled).toBe(false);

    toggle.click();
    await tick();
    expect(row.classList.contains("is-disabled")).toBe(true);
    expect(delaySelect().disabled).toBe(true);
  });
});

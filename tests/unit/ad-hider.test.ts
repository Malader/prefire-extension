import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_STORAGE_KEY } from "../../src/shared/constants";
import manifest from "../../src/manifest";

// Site-wide ad-hider: injects a <style> block that hides FACEIT's own
// "Go premium" upsell banners / ad slots. It rides the shared enabled-gate on
// the hideAdsEnabled feature key, the style is present only while BOTH the
// master kill-switch AND hideAdsEnabled are on, and it is added/removed live
// (no page reload). Mirrors the gate-driving pattern of profile-index-gate.

type ChangeListener = (
  changes: Record<string, { newValue?: unknown }>,
  area: string,
) => void;

let changeListeners: ChangeListener[] = [];
/** Current typed-settings blob the storage stub serves. */
let blob: Record<string, unknown> = {};

function fireChange(newValue: unknown, area = "local"): void {
  for (const l of changeListeners) l({ [SETTINGS_STORAGE_KEY]: { newValue } }, area);
}

function settle(ms = 0): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Fresh module state each test, the entry point wires the gate at import. */
async function importEntryPoint(): Promise<typeof import("../../src/content/ad-hider/index")> {
  vi.resetModules();
  return import("../../src/content/ad-hider/index");
}

describe("ad-hider content script — hideAdsEnabled gate", () => {
  beforeEach(() => {
    changeListeners = [];
    blob = {};
    for (const s of document.querySelectorAll("style")) s.remove();
    (globalThis as unknown as { chrome: unknown }).chrome = {
      storage: {
        local: {
          get: vi.fn(async () => ({ [SETTINGS_STORAGE_KEY]: blob })),
        },
        onChanged: {
          addListener: (l: ChangeListener) => {
            changeListeners.push(l);
          },
        },
      },
    };
  });

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
    for (const s of document.querySelectorAll("style")) s.remove();
  });

  it("injects the hiding <style> by default (empty blob → enabled)", async () => {
    const mod = await importEntryPoint();
    await settle();
    const style = document.getElementById(mod.AD_HIDER_STYLE_ID);
    expect(style).not.toBeNull();
    expect(style?.tagName).toBe("STYLE");
    // Targets the whole Ad* styled-component family, with !important.
    expect(style?.textContent).toContain('[class*="AdPlaceholder"]');
    expect(style?.textContent).toContain('[class*="AdPlacement"]');
    expect(style?.textContent).toContain('[class*="AdContainer"]');
    expect(style?.textContent).toContain("display:none !important");
  });

  it("injects NOTHING while hideAdsEnabled is false", async () => {
    blob = { extensionEnabled: true, hideAdsEnabled: false };
    const mod = await importEntryPoint();
    await settle();
    expect(document.getElementById(mod.AD_HIDER_STYLE_ID)).toBeNull();
  });

  it("stays enabled for a blob that predates the setting (missing key = on)", async () => {
    blob = { extensionEnabled: true };
    const mod = await importEntryPoint();
    await settle();
    expect(document.getElementById(mod.AD_HIDER_STYLE_ID)).not.toBeNull();
  });

  it("removes the <style> on a live OFF and re-injects on a live ON — no reload", async () => {
    const mod = await importEntryPoint();
    await settle();
    expect(document.getElementById(mod.AD_HIDER_STYLE_ID)).not.toBeNull();

    fireChange({ extensionEnabled: true, hideAdsEnabled: false });
    expect(document.getElementById(mod.AD_HIDER_STYLE_ID)).toBeNull();

    fireChange({ extensionEnabled: true, hideAdsEnabled: true });
    expect(document.getElementById(mod.AD_HIDER_STYLE_ID)).not.toBeNull();
  });

  it("master kill-switch OFF removes the <style> even with hideAdsEnabled on", async () => {
    const mod = await importEntryPoint();
    await settle();
    expect(document.getElementById(mod.AD_HIDER_STYLE_ID)).not.toBeNull();

    fireChange({ extensionEnabled: false, hideAdsEnabled: true });
    expect(document.getElementById(mod.AD_HIDER_STYLE_ID)).toBeNull();
  });

  it("injects a single <style> even if the gate boots twice", async () => {
    const mod = await importEntryPoint();
    await settle();
    // A same-value ON change must not append a duplicate.
    fireChange({ extensionEnabled: true, hideAdsEnabled: true });
    expect(document.querySelectorAll(`#${mod.AD_HIDER_STYLE_ID}`)).toHaveLength(1);
  });
});

describe("ad-hider manifest registration", () => {
  it("is registered site-wide at document_start (present before the first ad paints)", async () => {
    const resolved = (
      typeof manifest === "function"
        ? await (manifest as unknown as (env: { command: string; mode: string }) => unknown)({
            command: "build",
            mode: "production",
          })
        : manifest
    ) as { content_scripts?: Array<{ matches?: string[]; js?: string[]; run_at?: string }> };
    const entry = (resolved.content_scripts ?? []).find((cs) =>
      (cs.js ?? []).some((p) => p.includes("content/ad-hider/index.ts")),
    );
    expect(entry, "manifest content_scripts entry for the ad-hider").toBeDefined();
    expect(entry?.matches).toContain("https://www.faceit.com/*");
    expect(entry?.run_at).toBe("document_start");
  });
});

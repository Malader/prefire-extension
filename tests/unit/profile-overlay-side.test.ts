import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SETTINGS_STORAGE_KEY } from "../../src/shared/constants";
import { mountProfileOverlay } from "../../src/content/profile/profile-overlay";

// «Default side» (options → profileDefaultSide: ct / t / both) must actually
// drive the profile overlay render path: the setting picks which side segment
// starts active and which heatmap side(s) the card renders first. "both"
// (the advertised default) renders CT and T layers on one canvas.

const store: Record<string, unknown> = {};

function setupChrome(): void {
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      id: "test-extension",
      sendMessage: async (req: { kind: string; nickname?: string; map_name?: string }) => {
        switch (req.kind) {
          case "get_player_id_by_nickname":
            return { ok: true, data: { player_id: "pid-1", nickname: req.nickname } };
          case "list_maps":
            return { ok: true, data: { maps: [{ name: "Mirage", has_radar: true }] } };
          case "get_player_profile":
            return { ok: true, data: fakeProfile() };
          default:
            return { ok: true, data: undefined };
        }
      },
      getURL: (p: string) => `chrome-extension://test/${p}`,
    },
    storage: {
      local: {
        get: async (key: string) => ({ [key]: store[key] }),
        set: async (obj: Record<string, unknown>) => {
          Object.assign(store, obj);
        },
      },
    },
  };
}

function fakeProfile(): unknown {
  return {
    player_id: "pid-1",
    map_name: "Mirage",
    matches_used: 25,
    window_size: 30,
    grids: {},
    decoded_grids: {
      opening_grid_ct: { shape: [2, 2], cells: "AAAA" },
      opening_grid_t: { shape: [2, 2], cells: "AAAA" },
    },
    radar: { width: 64, height: 64 },
    opening_top_zones: {},
    opening_routes: {},
    aggression_profile: { opening_aggression_rate: 0.4, aggression_rate: 0.4 },
    rotation_profile: {},
    contact_profile: {},
    death_profile: {},
    quality_details: {},
    heatmap_assets: {},
    summary_short: "x",
    summary_long: "x",
    confidence_score: 0.5,
    data_quality: "medium",
    last_match_at: null,
    updated_at: new Date().toISOString(),
    profile_version: "1",
    warnings: [],
  };
}

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

async function waitFor<T>(get: () => T | null | undefined): Promise<T> {
  for (let i = 0; i < 40; i++) {
    const v = get();
    if (v) return v;
    await tick();
  }
  throw new Error("waitFor timed out");
}

function sideSeg(shellBody: HTMLElement): HTMLDivElement {
  const seg = Array.from(shellBody.querySelectorAll<HTMLDivElement>(".ctrl-row")).find((row) =>
    row.querySelector(".ctrl-label")?.textContent?.toLowerCase().includes("сторона"),
  )?.querySelector<HTMLDivElement>(".seg");
  if (!seg) throw new Error("side seg not found");
  return seg;
}

function activeSideLabel(shellBody: HTMLElement): string | null {
  return sideSeg(shellBody).querySelector("button.on")?.textContent ?? null;
}

describe("profile overlay — profileDefaultSide drives the initial side", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    for (const key of Object.keys(store)) delete store[key];
    setupChrome();
  });

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  // The phase and side controls at the top drive the heatmap, so the heatmap
  // comes directly below them, with the collapsible tactical map beneath it.
  it("orders the cards: heatmap right under the controls, tactical map below it", async () => {
    const shell = await mountProfileOverlay("Nomad");
    await waitFor(() => shell.body.querySelector(".heatmap-card"));
    await waitFor(() => shell.body.querySelector(".replay-card"));
    const children = Array.from(shell.body.querySelector(".content-area")!.children);
    const heatmapIdx = children.findIndex((c) => c.classList.contains("heatmap-card"));
    const replayIdx = children.findIndex((c) => c.classList.contains("replay-card"));
    expect(heatmapIdx).toBeGreaterThanOrEqual(0);
    expect(replayIdx).toBeGreaterThanOrEqual(0);
    expect(heatmapIdx).toBeLessThan(replayIdx);
    shell.destroy();
  });

  it("defaults to ОБЕ (matches the advertised options default) and renders CT+T", async () => {
    const shell = await mountProfileOverlay("Nomad");
    await waitFor(() => shell.body.querySelector(".heatmap-card"));
    expect(activeSideLabel(shell.body)).toBe("ОБЕ");
    const head = await waitFor(() =>
      shell.body.querySelector<HTMLHeadingElement>(".heatmap-card .heatmap-head h4"),
    );
    await waitFor(() => (head.textContent?.includes("CT+T") ? true : null));
    expect(head.textContent).toContain("CT+T");
    shell.destroy();
  });

  it("starts on T when profileDefaultSide is 't'", async () => {
    store[SETTINGS_STORAGE_KEY] = { profileDefaultSide: "t" };
    const shell = await mountProfileOverlay("Nomad");
    await waitFor(() => shell.body.querySelector(".heatmap-card"));
    expect(activeSideLabel(shell.body)).toBe("T");
    const head = shell.body.querySelector<HTMLHeadingElement>(".heatmap-card .heatmap-head h4")!;
    await waitFor(() => (/· T\b/.test(head.textContent ?? "") ? true : null));
    shell.destroy();
  });

  it("starts on CT when profileDefaultSide is 'ct'", async () => {
    store[SETTINGS_STORAGE_KEY] = { profileDefaultSide: "ct" };
    const shell = await mountProfileOverlay("Nomad");
    await waitFor(() => shell.body.querySelector(".heatmap-card"));
    expect(activeSideLabel(shell.body)).toBe("CT");
    shell.destroy();
  });

  it("the in-panel side control still switches between CT, T and ОБЕ", async () => {
    store[SETTINGS_STORAGE_KEY] = { profileDefaultSide: "ct" };
    const shell = await mountProfileOverlay("Nomad");
    await waitFor(() => shell.body.querySelector(".heatmap-card"));
    const seg = sideSeg(shell.body);
    const bothBtn = Array.from(seg.querySelectorAll("button")).find(
      (b) => b.textContent === "ОБЕ",
    )!;
    bothBtn.click();
    await tick();
    expect(activeSideLabel(shell.body)).toBe("ОБЕ");
    const head = shell.body.querySelector<HTMLHeadingElement>(".heatmap-card .heatmap-head h4")!;
    await waitFor(() => (head.textContent?.includes("CT+T") ? true : null));
    shell.destroy();
  });
});

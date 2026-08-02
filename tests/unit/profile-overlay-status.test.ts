import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountProfileOverlay } from "../../src/content/profile/profile-overlay";
import type { PlayerMapProfileResponse } from "../../src/shared/api-types";

// The read-time profile endpoint now always returns 200 with an honest status
// model. The profile overlay must render:
//   - building WITH data → full card + a "N из M · ещё K в обработке" line + heatmap host
//   - building with NO data yet → a "профиль собирается" placeholder, NOT "нет данных"
//   - empty → the honest "Нет данных по этой карте" state

const store: Record<string, unknown> = {};
let nextProfile: PlayerMapProfileResponse;

function baseProfile(over: Partial<PlayerMapProfileResponse>): PlayerMapProfileResponse {
  return {
    player_id: "pid-1",
    map_name: "Mirage",
    profile_status: "ready",
    pending_matches: 0,
    matches_used: 0,
    window_size: 30,
    grids: {},
    opening_top_zones: {},
    opening_routes: {},
    aggression_profile: {},
    rotation_profile: {},
    contact_profile: {},
    death_profile: {},
    quality_details: {},
    heatmap_assets: {},
    summary_short: "",
    summary_long: "",
    confidence_score: "0",
    data_quality: "none",
    last_match_at: null,
    updated_at: new Date().toISOString(),
    profile_version: "1",
    warnings: [],
    decoded_grids: null,
    radar: null,
    ...over,
  } as PlayerMapProfileResponse;
}

const buildingWithData = (): PlayerMapProfileResponse =>
  baseProfile({
    profile_status: "building",
    matches_used: 3,
    window_size: 30,
    pending_matches: 2,
    aggression_profile: { opening_aggression_rate: 0.4, aggression_rate: 0.4 },
    decoded_grids: { opening_grid_ct: { shape: [2, 2], cells: "AAAA" } as never },
    radar: { width: 64, height: 64 } as never,
  });

const buildingNoData = (): PlayerMapProfileResponse =>
  baseProfile({ profile_status: "building", matches_used: 0, pending_matches: 4 });

const emptyProfile = (): PlayerMapProfileResponse =>
  baseProfile({ profile_status: "empty", matches_used: 0, pending_matches: null });

// No feature profile (status "empty") but stored replay tracks produced grids +
// radar, e.g. after a feature_version bump. The heatmap must still render.
const emptyWithTracks = (): PlayerMapProfileResponse =>
  baseProfile({
    profile_status: "empty",
    matches_used: 0,
    pending_matches: null,
    decoded_grids: { opening_grid_ct: { shape: [2, 2], cells: "AAAA" } as never },
    radar: { width: 64, height: 64 } as never,
  });

function setupChrome(): void {
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      id: "test-extension",
      sendMessage: async (req: { kind: string; nickname?: string }) => {
        switch (req.kind) {
          case "get_player_id_by_nickname":
            return { ok: true, data: { player_id: "pid-1", nickname: req.nickname } };
          case "list_maps":
            return { ok: true, data: { maps: [{ name: "Mirage", has_radar: true }] } };
          case "get_player_profile":
            return { ok: true, data: nextProfile };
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

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

async function waitFor<T>(get: () => T | null | undefined): Promise<T> {
  for (let i = 0; i < 60; i++) {
    const v = get();
    if (v) return v;
    await tick();
  }
  throw new Error("waitFor timed out");
}

function contentText(shellBody: HTMLElement): string {
  return shellBody.querySelector<HTMLElement>(".content-area")?.textContent ?? "";
}

describe("profile overlay — read-time profile status", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    for (const key of Object.keys(store)) delete store[key];
    setupChrome();
  });

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("building WITH data shows the 'N из M' progress line and still renders the heatmap host", async () => {
    nextProfile = buildingWithData();
    const shell = await mountProfileOverlay("Nomad");
    const chip = await waitFor(() => shell.body.querySelector<HTMLElement>(".build-chip"));
    expect(chip.textContent).toContain("Профиль: 3 из 30 матчей");
    expect(chip.textContent).toContain("ещё 2 матча в обработке");
    // heatmap host is rendered alongside the stats (not gated away)
    expect(shell.body.querySelector(".heatmap-card")).not.toBeNull();
    expect(contentText(shell.body)).not.toContain("Нет данных по этой карте");
    shell.destroy();
  });

  it("building with NO data yet shows the 'в обработке' placeholder, not 'нет данных'", async () => {
    nextProfile = buildingNoData();
    const shell = await mountProfileOverlay("Nomad");
    const building = await waitFor(() =>
      shell.body.querySelector<HTMLElement>(".empty-state.building"),
    );
    expect(building.textContent).toContain("Профиль собирается");
    expect(building.textContent).toContain("ещё 4 матча в обработке");
    expect(contentText(shell.body)).not.toContain("Нет данных по этой карте");
    // nothing to draw yet
    expect(shell.body.querySelector(".heatmap-card")).toBeNull();
    shell.destroy();
  });

  it("empty status but stored-track heatmap still renders the heatmap (not gated away)", async () => {
    nextProfile = emptyWithTracks();
    const shell = await mountProfileOverlay("Nomad");
    // heatmap host renders from the stored tracks even without a feature profile
    expect(await waitFor(() => shell.body.querySelector(".heatmap-card"))).not.toBeNull();
    // must NOT fall back to the "нет данных" empty state...
    expect(contentText(shell.body)).not.toContain("Нет данных по этой карте");
    // ...and there are no stats (no features) to show
    expect(shell.body.querySelector(".stat-row")).toBeNull();
    shell.destroy();
  });

  it("empty still shows the honest 'Нет данных по этой карте' state", async () => {
    nextProfile = emptyProfile();
    const shell = await mountProfileOverlay("Nomad");
    await waitFor(() => {
      const t = contentText(shell.body);
      return t.includes("Нет данных по этой карте") ? t : null;
    });
    expect(shell.body.querySelector(".build-chip")).toBeNull();
    expect(shell.body.querySelector(".empty-state.building")).toBeNull();
    shell.destroy();
  });
});

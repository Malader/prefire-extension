import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountProfileOverlay } from "../../src/content/profile/profile-overlay";

// Two guards of the profile overlay's map selection:
//   1. the "no data" quick-pick buttons must honour the same BETA_MAPS gate as
//      the map tabs (a non-beta map with a radar must not become clickable);
//   2. selectMap must drop a stale get_player_profile response when the user
//      has already switched to another map (older response must not overwrite
//      the newer one).
// BETA_MAPS is widened to two maps so a race between two selectable maps can
// be driven through the real tab UI.

vi.mock("../../src/shared/constants", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/shared/constants")>();
  return { ...actual, BETA_MAPS: new Set(["mirage", "dust2"]) };
});

interface ProfileRequest {
  map: string;
  resolve: (res: unknown) => void;
}

let profileRequests: ProfileRequest[] = [];
let profileResponder: ((req: { map_name: string }) => unknown) | null = null;

function setupChrome(maps: Array<{ name: string; has_radar: boolean }>): void {
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      // Live context (an orphaned script has no runtime.id).
      id: "test-extension",
      sendMessage: async (req: { kind: string; nickname?: string; map_name?: string }) => {
        switch (req.kind) {
          case "get_player_id_by_nickname":
            return { ok: true, data: { player_id: "pid-1", nickname: req.nickname } };
          case "list_maps":
            return { ok: true, data: { maps } };
          case "get_player_profile": {
            if (profileResponder) return profileResponder(req as { map_name: string });
            return new Promise((resolve) => {
              profileRequests.push({ map: req.map_name!, resolve });
            });
          }
          default:
            return { ok: true, data: undefined };
        }
      },
      getURL: (p: string) => `chrome-extension://test/${p}`,
    },
    storage: {
      local: {
        get: async () => ({}),
        set: async () => undefined,
      },
    },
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

function fakeProfile(map: string, mark: string): unknown {
  return {
    player_id: "pid-1",
    map_name: map,
    matches_used: 3,
    window_size: 5,
    grids: {},
    // The marker rides through a top-zone name: warning chips now render only
    // KNOWN backend strings (translated), so arbitrary markers would be dropped.
    opening_top_zones: { top: [{ name: mark, frequency: 0.5, count: 1 }] },
    opening_routes: {},
    aggression_profile: { opening_aggression_rate: 0.4, aggression_rate: 0.4 },
    rotation_profile: {},
    contact_profile: {},
    death_profile: {},
    quality_details: {},
    heatmap_assets: {},
    summary_short: mark,
    summary_long: mark,
    confidence_score: 0.5,
    data_quality: "medium",
    last_match_at: null,
    updated_at: new Date().toISOString(),
    profile_version: "1",
    warnings: [],
  };
}

describe("profile overlay — beta gate and stale-response guard in selectMap", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    profileRequests = [];
    profileResponder = null;
  });

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("does not offer a non-beta map in the 'no data' quick-pick row even when it has a radar", async () => {
    // Inferno has a radar but is NOT in BETA_MAPS, the map tab for it is
    // disabled, so the quick-pick must not become a side door.
    setupChrome([
      { name: "Mirage", has_radar: true },
      { name: "Dust2", has_radar: true },
      { name: "Inferno", has_radar: true },
    ]);
    profileResponder = () => ({ ok: false, error: "PROFILE_NOT_FOUND" });

    const shell = await mountProfileOverlay("Nomad");
    const actions = await waitFor(() => shell.body.querySelector<HTMLDivElement>(".actions"));
    const labels = Array.from(actions.querySelectorAll("button")).map((b) => b.textContent);
    expect(labels).toContain("Dust2"); // beta map with radar, legitimate suggestion
    expect(labels).not.toContain("Inferno"); // non-beta, must stay gated

    shell.destroy();
  });

  it("ignores a stale profile response after the user switched to another map", async () => {
    setupChrome([
      { name: "Mirage", has_radar: true },
      { name: "Dust2", has_radar: true },
    ]);

    const shell = await mountProfileOverlay("Nomad");

    // Auto-select fires the Mirage request; hold it open.
    await waitFor(() => (profileRequests.length >= 1 ? true : null));
    expect(profileRequests[0].map).toBe("Mirage");

    // User switches to Dust2 while Mirage is still loading.
    const dust2Tab = await waitFor(() =>
      Array.from(shell.body.querySelectorAll<HTMLButtonElement>(".map-tab")).find(
        (b) => b.textContent === "Dust2",
      ),
    );
    dust2Tab.click();
    await waitFor(() => (profileRequests.length >= 2 ? true : null));
    expect(profileRequests[1].map).toBe("Dust2");

    const renderedMarks = (): string =>
      Array.from(shell.body.querySelectorAll(".zone-name"))
        .map((c) => c.textContent ?? "")
        .join(" ");

    // Newer (Dust2) response lands first…
    profileRequests[1].resolve({ ok: true, data: fakeProfile("Dust2", "DUST2-MARK") });
    await waitFor(() => (renderedMarks().includes("DUST2-MARK") ? true : null));

    // …then the stale Mirage response arrives and must be dropped.
    profileRequests[0].resolve({ ok: true, data: fakeProfile("Mirage", "MIRAGE-MARK") });
    await tick();
    await tick();

    const marks = renderedMarks();
    expect(marks).toContain("DUST2-MARK");
    expect(marks).not.toContain("MIRAGE-MARK");

    shell.destroy();
  });
});

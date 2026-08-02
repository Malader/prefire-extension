import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountOverlayShell } from "../../src/content/shared/overlay-shell";
import { mountRoomReplayPanel } from "../../src/content/room/room-replay-panel";
import { REPLAY_PANEL_ATTR } from "../../src/content/shared/injected-attrs";
import { renderPlayerCard } from "../../src/render/player-card";
import type { PlayerMapProfileResponse } from "../../src/shared/api-types";

// The Prefire brand lockup (mark SVG + PREFIRE wordmark + BETA badge) is the
// single visual identity of every injected surface. These tests pin:
//   1. the overlay shell head renders the lockup and parses "Prefire scout"
//      into a muted suffix ("scout"), including through setTitle;
//   2. the room replay panel header carries the same lockup and does NOT
//      expose the removed ".open" (broadcast view) button;
//   3. the player card no longer renders the textual insight/summary block
//      (summary text, quality chip, expander).

function setupChrome(): void {
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: { local: { get: async () => ({}) } },
    // `id` present = live context (an orphaned script has no runtime.id).
    runtime: { id: "test-extension", sendMessage: async () => ({ ok: true, data: true }) },
  };
}

/** Collect all text by walking childNodes (happy-dom's TreeWalker is a no-op). */
function collectText(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? "";
  let out = "";
  for (const child of Array.from(node.childNodes)) out += collectText(child);
  return out;
}

function fakeProfile(overrides: Partial<PlayerMapProfileResponse> = {}): PlayerMapProfileResponse {
  return {
    player_id: "pid-1",
    map_name: "Mirage",
    matches_used: 25,
    window_size: 30,
    grids: {},
    opening_top_zones: {},
    opening_routes: {},
    aggression_profile: { opening_aggression_rate: 0.4, aggression_rate: 0.4 },
    rotation_profile: {},
    contact_profile: {},
    death_profile: {},
    quality_details: {},
    heatmap_assets: {},
    summary_short: "On Mirage the player most often opens CT rounds from ctspawn",
    summary_long:
      "On Mirage the player most often opens CT rounds from ctspawn, commonly following " +
      "ctspawn>shop>bombsite_b>underpass, and rotates late through connector after first " +
      "contact — a long auto-generated blurb well past the old clamp threshold.",
    confidence_score: 0.5,
    data_quality: "medium",
    last_match_at: null,
    updated_at: new Date().toISOString(),
    profile_version: "1",
    warnings: [],
    ...overrides,
  } as PlayerMapProfileResponse;
}

describe("overlay shell — Prefire brand lockup in the head", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    setupChrome();
  });
  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("renders mark svg + PRE/FIRE wordmark + BETA badge in the head", () => {
    const shell = mountOverlayShell();
    const brand = shell.shadow.querySelector<HTMLElement>(".head .brand")!;
    expect(brand).toBeTruthy();

    // The lock-on radar mark, clip id namespaced per call site.
    const mark = brand.querySelector("svg");
    expect(mark).toBeTruthy();
    expect(mark!.innerHTML).toContain("pf-clip-overlay");

    // The wordmark splits PREFIRE into orange PRE + white FIRE.
    const word = brand.querySelector<HTMLElement>(".pf-word")!;
    expect(word).toBeTruthy();
    expect(word.querySelector(".pf-pre")!.textContent).toBe("PRE");
    expect(word.querySelector(".pf-fire")!.textContent).toBe("FIRE");
    expect(collectText(word)).toBe("PREFIRE");

    const badge = brand.querySelector<HTMLElement>(".pf-beta")!;
    expect(badge).toBeTruthy();
    expect(badge.textContent).toBe("BETA");

    // The legacy .brand-logo / .brand-name markup is gone.
    expect(brand.querySelector(".brand-logo")).toBeNull();
    expect(brand.querySelector(".brand-name")).toBeNull();

    shell.destroy();
  });

  it('parses "Prefire скаут" (the room overlay title) into the muted suffix "скаут"', () => {
    const shell = mountOverlayShell({ title: "Prefire скаут" });
    const suffix = shell.shadow.querySelector<HTMLElement>(".brand .brand-suffix")!;
    expect(suffix.textContent).toBe("скаут");
    shell.destroy();
  });

  it("keeps the suffix empty for the bare default title", () => {
    const shell = mountOverlayShell();
    const suffix = shell.shadow.querySelector<HTMLElement>(".brand .brand-suffix")!;
    expect(suffix.textContent).toBe("");
    shell.destroy();
  });

  it("routes setTitle through the same parser", () => {
    const shell = mountOverlayShell({ title: "Prefire скаут" });
    const suffix = shell.shadow.querySelector<HTMLElement>(".brand .brand-suffix")!;

    shell.setTitle("Prefire — heatmap");
    expect(suffix.textContent).toBe("heatmap");

    // A title that does not start with the brand renders as-is.
    shell.setTitle("Scout");
    expect(suffix.textContent).toBe("Scout");

    shell.destroy();
  });
});

describe("room replay panel — brand lockup, no broadcast button", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    setupChrome();
  });
  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("renders the lockup in the header bar", () => {
    const panel = mountRoomReplayPanel();
    const host = document.querySelector<HTMLElement>(`[${REPLAY_PANEL_ATTR}]`)!;
    const bar = host.shadowRoot!.querySelector<HTMLElement>(".bar")!;

    const brand = bar.querySelector<HTMLElement>(".brand")!;
    expect(brand).toBeTruthy();
    expect(brand.querySelector("svg")!.innerHTML).toContain("pf-clip-room-panel");
    expect(brand.querySelector(".pf-word .pf-pre")!.textContent).toBe("PRE");
    expect(brand.querySelector(".pf-word .pf-fire")!.textContent).toBe("FIRE");
    expect(brand.querySelector(".pf-beta")!.textContent).toBe("BETA");

    // The old dot + separator header decorations are gone.
    expect(bar.querySelector(".dot")).toBeNull();
    expect(bar.querySelector(".sep")).toBeNull();
    // The title label survives next to the lockup.
    expect(bar.querySelector(".ttl")!.textContent).toBe("Тактическая карта");

    panel.destroy();
  });

  it('does NOT render the ".open" broadcast button (users must never see it)', () => {
    const panel = mountRoomReplayPanel();
    const host = document.querySelector<HTMLElement>(`[${REPLAY_PANEL_ATTR}]`)!;
    const bar = host.shadowRoot!.querySelector<HTMLElement>(".bar")!;

    expect(bar.querySelector("button.open")).toBeNull();
    const titles = Array.from(bar.querySelectorAll("button")).map((b) => b.title);
    expect(titles).not.toContain("Открыть полный broadcast-вид в новой вкладке");
    // The close button is still there.
    expect(bar.querySelector("button.close")).toBeTruthy();

    panel.destroy();
  });
});

describe("player card — textual insight block removed", () => {
  it("renders no summary text, quality chip or expander", () => {
    const frag = renderPlayerCard(fakeProfile());
    const root = document.createElement("div");
    root.appendChild(frag);

    expect(root.querySelector(".summary")).toBeNull();
    expect(root.querySelector(".summary-text")).toBeNull();
    expect(root.querySelector(".quality-tag")).toBeNull();
    expect(root.querySelector(".sum-toggle")).toBeNull();

    const text = collectText(root);
    expect(text).not.toContain("развернуть");
    expect(text).not.toContain("most often opens CT rounds");
    expect(text).not.toContain("medium");

    // The stat row survives the removal.
    expect(root.querySelector(".stat-row")).toBeTruthy();
  });

  it("renders no warn-chips at all — even when the backend sends warnings", () => {
    const frag = renderPlayerCard(
      fakeProfile({
        matches_used: 2, // used to produce a local low-sample chip
        warnings: [
          "Profile is based on a limited number of map matches.",
          "Most source matches are relatively old.",
          "Profile uses cross-map fallback and is less reliable.",
        ],
      }),
    );
    const root = document.createElement("div");
    root.appendChild(frag);

    expect(root.querySelector(".warn-chip")).toBeNull();
    const text = collectText(root);
    expect(text).not.toContain("Низкая выборка");
    expect(text).not.toContain("Профиль построен на небольшом числе матчей");
    expect(text).not.toContain("Большинство матчей в выборке давние");
    expect(text).not.toContain("Использованы данные с других карт");
    // The raw English never reaches the DOM either.
    expect(text).not.toContain("limited number of map matches");
    expect(text).not.toContain("relatively old");

    // The stat row survives the removal.
    expect(root.querySelector(".stat-row")).toBeTruthy();
  });
});

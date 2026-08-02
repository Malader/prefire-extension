import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_BACKEND_URL, SETTINGS_STORAGE_KEY } from "../../src/shared/constants";

// Minimal chrome.storage.local stub backed by a plain object. settings.ts only
// touches chrome inside its functions, so defining the global before calling
// them is enough.
const store: Record<string, unknown> = {};

(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: {
    local: {
      async get(key: string) {
        return { [key]: store[key] };
      },
      async set(obj: Record<string, unknown>) {
        Object.assign(store, obj);
      },
      async remove(key: string) {
        delete store[key];
      },
    },
  },
};

import {
  loadSettings,
  migrateLegacyUiSettings,
  purgeLegacyFaceitApiKey,
  purgeLegacyTelemetryFlag,
  runLegacySettingsMigrations,
  saveSettings,
} from "../../src/background/settings";

beforeEach(() => {
  for (const key of Object.keys(store)) delete store[key];
});

describe("loadSettings", () => {
  it("defaults to the baked backend URL and contains no faceitApiKey", async () => {
    const settings = await loadSettings();
    expect(settings.backendUrl).toBe(DEFAULT_BACKEND_URL);
    expect(settings.extensionEnabled).toBe(true);
    expect(settings.autoAcceptMatch).toBe(true);
    expect("faceitApiKey" in settings).toBe(false);
    // The "send anonymous usage stats" toggle is gone: no per-user flag in the
    // typed settings anymore (telemetry rides the master kill-switch alone).
    expect("telemetryEnabled" in settings).toBe(false);
  });
});

describe("extensionEnabled — master kill-switch", () => {
  it("normalizes to enabled when the stored blob predates the setting", async () => {
    store[SETTINGS_STORAGE_KEY] = { backendUrl: "https://example.test" };
    expect((await loadSettings()).extensionEnabled).toBe(true);
  });

  it("persists OFF, survives a reload, and flips back ON", async () => {
    await saveSettings({ extensionEnabled: false });
    expect(
      (store[SETTINGS_STORAGE_KEY] as { extensionEnabled?: boolean }).extensionEnabled,
    ).toBe(false);
    expect((await loadSettings()).extensionEnabled).toBe(false);

    await saveSettings({ extensionEnabled: true });
    expect((await loadSettings()).extensionEnabled).toBe(true);
  });

  it("saving other settings does not disturb a stored OFF", async () => {
    await saveSettings({ extensionEnabled: false });
    await saveSettings({ autoAcceptMatch: false });
    const settings = await loadSettings();
    expect(settings.extensionEnabled).toBe(false);
    expect(settings.autoAcceptMatch).toBe(false);
  });
});

describe("autoAcceptDelaySeconds — delay before auto-accepting", () => {
  it("defaults to 3 seconds (the historical fixed grace window) when unset", async () => {
    expect((await loadSettings()).autoAcceptDelaySeconds).toBe(3);
    // Blob predating the setting → same default, existing users see no change.
    store[SETTINGS_STORAGE_KEY] = { backendUrl: "https://example.test" };
    expect((await loadSettings()).autoAcceptDelaySeconds).toBe(3);
  });

  it("clamps out-of-range values into 0–10", async () => {
    store[SETTINGS_STORAGE_KEY] = { autoAcceptDelaySeconds: -4 };
    expect((await loadSettings()).autoAcceptDelaySeconds).toBe(0);
    store[SETTINGS_STORAGE_KEY] = { autoAcceptDelaySeconds: 99 };
    expect((await loadSettings()).autoAcceptDelaySeconds).toBe(10);
  });

  it("rounds fractional values to whole seconds", async () => {
    store[SETTINGS_STORAGE_KEY] = { autoAcceptDelaySeconds: 4.6 };
    expect((await loadSettings()).autoAcceptDelaySeconds).toBe(5);
    store[SETTINGS_STORAGE_KEY] = { autoAcceptDelaySeconds: 2.4 };
    expect((await loadSettings()).autoAcceptDelaySeconds).toBe(2);
  });

  it("falls back to the default on non-numeric garbage", async () => {
    for (const garbage of [Number.NaN, Number.POSITIVE_INFINITY, "7", null, true, {}]) {
      store[SETTINGS_STORAGE_KEY] = { autoAcceptDelaySeconds: garbage };
      expect((await loadSettings()).autoAcceptDelaySeconds).toBe(3);
    }
  });

  it("saveSettings clamps/rounds the delay at the storage choke-point too", async () => {
    expect((await saveSettings({ autoAcceptDelaySeconds: 22 })).autoAcceptDelaySeconds).toBe(10);
    expect(
      (store[SETTINGS_STORAGE_KEY] as { autoAcceptDelaySeconds?: number }).autoAcceptDelaySeconds,
    ).toBe(10);
    expect((await saveSettings({ autoAcceptDelaySeconds: -1 })).autoAcceptDelaySeconds).toBe(0);
    expect((await saveSettings({ autoAcceptDelaySeconds: 6.5 })).autoAcceptDelaySeconds).toBe(7);
    expect((await saveSettings({ autoAcceptDelaySeconds: 5 })).autoAcceptDelaySeconds).toBe(5);
    expect((await loadSettings()).autoAcceptDelaySeconds).toBe(5);
  });
});

describe("purgeLegacyFaceitApiKey", () => {
  it("deletes a stored legacy key and keeps every other field", async () => {
    store[SETTINGS_STORAGE_KEY] = {
      backendUrl: "https://example.test",
      faceitApiKey: "legacy-secret",
      autoAcceptMatch: false,
    };
    await purgeLegacyFaceitApiKey();
    expect(store[SETTINGS_STORAGE_KEY]).toEqual({
      backendUrl: "https://example.test",
      autoAcceptMatch: false,
    });
  });

  it("is a no-op when no legacy key is stored", async () => {
    store[SETTINGS_STORAGE_KEY] = { backendUrl: "https://example.test" };
    await purgeLegacyFaceitApiKey();
    expect(store[SETTINGS_STORAGE_KEY]).toEqual({ backendUrl: "https://example.test" });
  });
});

describe("positionMapMessages — per-map picker messages", () => {
  it("defaults to an empty record, including for a blob that predates the setting", async () => {
    expect((await loadSettings()).positionMapMessages).toEqual({});
    store[SETTINGS_STORAGE_KEY] = { backendUrl: "https://example.test" };
    expect((await loadSettings()).positionMapMessages).toEqual({});
  });

  it("normalizes at the storage choke-point: canonical keys, trim, drop empties", async () => {
    const saved = await saveSettings({
      positionMapMessages: {
        "Dust II": "  б длина  ",
        de_mirage: "мид мой",
        de_nuke: "   ",
        "not-a-map": "куда-то",
      },
    });
    expect(saved.positionMapMessages).toEqual({
      de_dust2: "б длина",
      de_mirage: "мид мой",
    });
  });

  it("drops non-object garbage on load and clips messages to 100 chars", async () => {
    store[SETTINGS_STORAGE_KEY] = { positionMapMessages: ["массив"] };
    expect((await loadSettings()).positionMapMessages).toEqual({});
    const long = "x".repeat(500);
    const saved = await saveSettings({ positionMapMessages: { de_inferno: long } });
    expect(saved.positionMapMessages.de_inferno).toHaveLength(100);
  });

  it("room-extras toggles default to on, including for pre-setting blobs", async () => {
    store[SETTINGS_STORAGE_KEY] = { backendUrl: "https://example.test" };
    const s = await loadSettings();
    expect(s.roomStatsEnabled).toBe(true);
    expect(s.haveWeMetEnabled).toBe(true);
    expect(s.teamEloEnabled).toBe(true);
    expect(s.autoCopyIpEnabled).toBe(true);
    expect(s.regionFlagEnabled).toBe(true);
    expect(s.mapPredictorEnabled).toBe(true);
    expect(s.positionPickerEnabled).toBe(true);
  });
});

describe("purgeLegacyTelemetryFlag", () => {
  // The "send anonymous usage stats" toggle is removed from the options UI,
  // nothing reads the stored flag anymore, so the migration drops it (both
  // states) and keeps every other field.
  it("deletes a stored legacy flag and keeps every other field", async () => {
    store[SETTINGS_STORAGE_KEY] = {
      backendUrl: "https://example.test",
      telemetryEnabled: false,
      autoAcceptMatch: false,
    };
    await purgeLegacyTelemetryFlag();
    expect(store[SETTINGS_STORAGE_KEY]).toEqual({
      backendUrl: "https://example.test",
      autoAcceptMatch: false,
    });
  });

  it("is a no-op when no legacy flag is stored", async () => {
    store[SETTINGS_STORAGE_KEY] = { backendUrl: "https://example.test" };
    await purgeLegacyTelemetryFlag();
    expect(store[SETTINGS_STORAGE_KEY]).toEqual({ backendUrl: "https://example.test" });
  });

  it("runs as part of runLegacySettingsMigrations", async () => {
    store[SETTINGS_STORAGE_KEY] = { telemetryEnabled: true };
    await runLegacySettingsMigrations();
    expect(store[SETTINGS_STORAGE_KEY]).toEqual({});
  });
});

describe("runLegacySettingsMigrations", () => {
  // Regression: these two migrations used to be fired concurrently and raced
  // on the same storage key, migrate re-persisted the FACEIT key that purge
  // had just deleted. Running the combined entry point over a blob that needs
  // BOTH migrations must end with the URL migrated AND the secret gone.
  it("migrates the backend URL and purges the legacy key in one pass", async () => {
    store[SETTINGS_STORAGE_KEY] = {
      backendUrl: "http://127.0.0.1:8000",
      faceitApiKey: "legacy-secret",
      autoAcceptMatch: false,
    };
    await runLegacySettingsMigrations();
    expect(store[SETTINGS_STORAGE_KEY]).toEqual({
      backendUrl: DEFAULT_BACKEND_URL,
      autoAcceptMatch: false,
    });
    // Persisted once-only flag (stable storage contract, not an internal detail).
    expect(store["prefire.backendUrlMigrated.v1"]).toBe(true);
  });

  it("still purges the legacy key when the URL migration fails", async () => {
    store[SETTINGS_STORAGE_KEY] = {
      backendUrl: "https://example.test",
      faceitApiKey: "legacy-secret",
    };
    const local = (
      globalThis as unknown as {
        chrome: { storage: { local: { get(key: string): Promise<Record<string, unknown>> } } };
      }
    ).chrome.storage.local;
    const realGet = local.get;
    // The migration's first storage access is its flag read, make it blow up.
    let failed = false;
    local.get = async (key: string) => {
      if (!failed) {
        failed = true;
        throw new Error("storage unavailable");
      }
      return realGet(key);
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await runLegacySettingsMigrations();
    } finally {
      local.get = realGet;
      warn.mockRestore();
    }
    expect(failed).toBe(true);
    expect(store[SETTINGS_STORAGE_KEY]).toEqual({ backendUrl: "https://example.test" });
  });
});

describe("saveSettings", () => {
  it("never persists a non-http(s) backend URL", async () => {
    const saved = await saveSettings({ backendUrl: "javascript:alert(1)" });
    expect(saved.backendUrl).toBe(DEFAULT_BACKEND_URL);
  });
});

describe("profile / room feature settings — defaults and normalization", () => {
  it("defaults: both feature switches on, sidebar default state, both sides", async () => {
    const settings = await loadSettings();
    expect(settings.profileOverlayEnabled).toBe(true);
    expect(settings.roomScoutEnabled).toBe(true);
    expect(settings.profileDefaultState).toBe("sidebar");
    expect(settings.profileDefaultSide).toBe("both");
    // Blob predating the settings → same defaults, existing users see no change.
    store[SETTINGS_STORAGE_KEY] = { backendUrl: "https://example.test" };
    const legacy = await loadSettings();
    expect(legacy.profileOverlayEnabled).toBe(true);
    expect(legacy.roomScoutEnabled).toBe(true);
    expect(legacy.profileDefaultState).toBe("sidebar");
    expect(legacy.profileDefaultSide).toBe("both");
  });

  it("persists OFF for both feature switches and flips back ON", async () => {
    await saveSettings({ profileOverlayEnabled: false, roomScoutEnabled: false });
    let s = await loadSettings();
    expect(s.profileOverlayEnabled).toBe(false);
    expect(s.roomScoutEnabled).toBe(false);
    await saveSettings({ profileOverlayEnabled: true, roomScoutEnabled: true });
    s = await loadSettings();
    expect(s.profileOverlayEnabled).toBe(true);
    expect(s.roomScoutEnabled).toBe(true);
  });

  it("normalizes garbage enum values to their defaults on load", async () => {
    store[SETTINGS_STORAGE_KEY] = { profileDefaultState: "banana", profileDefaultSide: 42 };
    const s = await loadSettings();
    expect(s.profileDefaultState).toBe("sidebar");
    expect(s.profileDefaultSide).toBe("both");
  });

  it("keeps valid enum values on load", async () => {
    store[SETTINGS_STORAGE_KEY] = { profileDefaultState: "chip", profileDefaultSide: "t" };
    const s = await loadSettings();
    expect(s.profileDefaultState).toBe("chip");
    expect(s.profileDefaultSide).toBe("t");
  });

  it("saveSettings normalizes enum garbage at the storage choke-point too", async () => {
    const saved = await saveSettings({
      profileDefaultState: "banana" as never,
      profileDefaultSide: "up" as never,
    });
    expect(saved.profileDefaultState).toBe("sidebar");
    expect(saved.profileDefaultSide).toBe("both");
    expect(
      (store[SETTINGS_STORAGE_KEY] as { profileDefaultState?: string }).profileDefaultState,
    ).toBe("sidebar");
  });
});

describe("hideAdsEnabled — hiding FACEIT ads", () => {
  it("defaults to on, including for a blob that predates the setting", async () => {
    expect((await loadSettings()).hideAdsEnabled).toBe(true);
    store[SETTINGS_STORAGE_KEY] = { backendUrl: "https://example.test" };
    expect((await loadSettings()).hideAdsEnabled).toBe(true);
  });

  it("persists OFF, survives a reload, and flips back ON", async () => {
    await saveSettings({ hideAdsEnabled: false });
    expect((store[SETTINGS_STORAGE_KEY] as { hideAdsEnabled?: boolean }).hideAdsEnabled).toBe(false);
    expect((await loadSettings()).hideAdsEnabled).toBe(false);

    await saveSettings({ hideAdsEnabled: true });
    expect((await loadSettings()).hideAdsEnabled).toBe(true);
  });
});

describe("migrateLegacyUiSettings", () => {
  // Options builds before the typed profile settings persisted the "Player
  // profile" controls into an options-page-only bag that no runtime code ever
  // read. Migrate the user's stored choices into the typed blob exactly once
  // and delete the bag (incl. the removed low-conf-warn key), same
  // "stale keys must not linger" rule as purgeLegacyFaceitApiKey.
  const LEGACY_BAG_KEY = "prefire_ui_settings_v1";

  it("moves the legacy ui-settings bag into typed settings and deletes the bag", async () => {
    store[LEGACY_BAG_KEY] = {
      "profile-enabled": false,
      "default-state": "chip",
      "default-side": "t",
      "low-conf-warn": false,
    };
    await migrateLegacyUiSettings();
    const s = await loadSettings();
    expect(s.profileOverlayEnabled).toBe(false);
    expect(s.profileDefaultState).toBe("chip");
    expect(s.profileDefaultSide).toBe("t");
    expect(LEGACY_BAG_KEY in store).toBe(false);
    // The removed low-conf toggle must NOT leak into the typed blob.
    expect(store[SETTINGS_STORAGE_KEY]).not.toHaveProperty("low-conf-warn");
  });

  it("drops invalid bag values instead of persisting them", async () => {
    store[LEGACY_BAG_KEY] = {
      "profile-enabled": "yes",
      "default-state": "banana",
      "default-side": true,
    };
    await migrateLegacyUiSettings();
    const s = await loadSettings();
    expect(s.profileOverlayEnabled).toBe(true);
    expect(s.profileDefaultState).toBe("sidebar");
    expect(s.profileDefaultSide).toBe("both");
    expect(LEGACY_BAG_KEY in store).toBe(false);
  });

  it("is a no-op when no bag is stored", async () => {
    await migrateLegacyUiSettings();
    expect(LEGACY_BAG_KEY in store).toBe(false);
    expect(SETTINGS_STORAGE_KEY in store).toBe(false); // nothing written
  });

  it("runs as part of runLegacySettingsMigrations", async () => {
    store[LEGACY_BAG_KEY] = { "profile-enabled": false };
    await runLegacySettingsMigrations();
    expect((await loadSettings()).profileOverlayEnabled).toBe(false);
    expect(LEGACY_BAG_KEY in store).toBe(false);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_STORAGE_KEY } from "../../src/shared/constants";
import { EXTENSION_DISABLED_ERROR } from "../../src/shared/messaging";

// Master kill-switch: while `extensionEnabled` is false the message router must
// refuse every kind that can reach the network (backend + FACEIT proxy) with a
// distinct error, but keep serving the settings surface, otherwise the options
// page / toolbar popup could never switch the extension back on.

type Listener = (
  req: unknown,
  sender: unknown,
  sendResponse: (res: { ok: boolean; data?: unknown; error?: string }) => void,
) => boolean;

let listener: Listener | null = null;
let fetchMock: ReturnType<typeof vi.fn>;
const store: Record<string, unknown> = {};

function setupChrome(): void {
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      getManifest: () => ({ version: "0.0.0-test" }),
      onMessage: {
        addListener: (l: Listener) => {
          listener = l;
        },
      },
      onInstalled: { addListener: vi.fn() },
      openOptionsPage: vi.fn(),
    },
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: store[key] })),
        set: vi.fn(async (obj: Record<string, unknown>) => {
          Object.assign(store, obj);
        }),
      },
      onChanged: { addListener: vi.fn() },
    },
    alarms: { create: vi.fn(), onAlarm: { addListener: vi.fn() } },
  };
}

function dispatch(req: unknown): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  return new Promise((resolve) => {
    listener!(req, {}, resolve);
  });
}

const LIVE_MATCH_ID = "1-00000000-1111-2222-3333-444444444444";

describe("background dispatch — master kill-switch guard", () => {
  beforeEach(async () => {
    listener = null;
    for (const key of Object.keys(store)) delete store[key];
    setupChrome();
    // A real Response (not a bare {json} fake): backend-api now consumes the
    // body via arrayBuffer() inside its failover loop, which a fake lacks.
    fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ match_id: LIVE_MATCH_ID }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.resetModules();
    await import("../../src/background/index");
    expect(listener).not.toBeNull();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("refuses every network-bound message while disabled, without touching fetch", async () => {
    store[SETTINGS_STORAGE_KEY] = { extensionEnabled: false };
    for (const req of [
      { kind: "get_match", match_id: LIVE_MATCH_ID },
      { kind: "get_inline_players", match_id: LIVE_MATCH_ID },
      { kind: "get_player_profile", player_id: "p-1", map_name: "mirage" },
      { kind: "get_player_id_by_nickname", nickname: "someone" },
      { kind: "list_maps" },
      { kind: "fetch_radar_image", map_name: "mirage" },
      { kind: "ping_backend" },
      { kind: "track", name: "anything" },
      { kind: "get_online" },
    ]) {
      const res = await dispatch(req);
      expect(res.ok).toBe(false);
      expect(res.error).toBe(EXTENSION_DISABLED_ERROR);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps serving get_settings while disabled (popup must show real state)", async () => {
    store[SETTINGS_STORAGE_KEY] = { extensionEnabled: false };
    const res = await dispatch({ kind: "get_settings" });
    expect(res.ok).toBe(true);
    expect((res.data as { extensionEnabled?: boolean }).extensionEnabled).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps serving set_settings while disabled, so the switch can be flipped back on", async () => {
    store[SETTINGS_STORAGE_KEY] = { extensionEnabled: false };
    const off = await dispatch({ kind: "get_match", match_id: LIVE_MATCH_ID });
    expect(off.ok).toBe(false);

    const set = await dispatch({ kind: "set_settings", settings: { extensionEnabled: true } });
    expect(set.ok).toBe(true);
    expect((set.data as { extensionEnabled?: boolean }).extensionEnabled).toBe(true);

    const on = await dispatch({ kind: "get_match", match_id: LIVE_MATCH_ID });
    expect(on.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalled();
  });

  it("serves network messages normally when the setting is absent (default enabled)", async () => {
    const res = await dispatch({ kind: "get_match", match_id: LIVE_MATCH_ID });
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalled();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TelemetryClient } from "../../src/shared/telemetry";

function installChromeMock() {
  const store = new Map<string, unknown>();
  (globalThis as any).chrome = {
    storage: {
      local: {
        get: vi.fn(async (key: string) => {
          const k = typeof key === "string" ? key : Object.keys(key)[0];
          return store.has(k) ? { [k]: store.get(k) } : {};
        }),
        set: vi.fn(async (obj: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(obj)) store.set(k, v);
        }),
      },
    },
  };
  return store;
}

const ENABLED = () => Promise.resolve(true);

beforeEach(() => {
  installChromeMock();
  (globalThis as any).fetch = vi.fn(async () => ({ ok: true, json: async () => ({}) }));
});
afterEach(() => vi.restoreAllMocks());

describe("TelemetryClient", () => {
  it("is a no-op when baseUrl is empty (dormant)", async () => {
    const c = new TelemetryClient({ baseUrl: "", extVersion: "0.1.0", isEnabled: ENABLED });
    await c.trackEvent("room_overlay_shown", { map: "mirage" });
    await c.flush();
    await c.heartbeat();
    expect((globalThis as any).fetch).not.toHaveBeenCalled();
  });

  it("is a no-op when disabled by the user", async () => {
    const c = new TelemetryClient({ baseUrl: "https://t.example", extVersion: "0.1.0", isEnabled: () => Promise.resolve(false) });
    await c.trackEvent("room_overlay_shown");
    await c.flush();
    expect((globalThis as any).fetch).not.toHaveBeenCalled();
  });

  it("flushes queued events to /v1/events with a stable install_id", async () => {
    const c = new TelemetryClient({ baseUrl: "https://t.example/", extVersion: "0.1.0", isEnabled: ENABLED });
    await c.trackEvent("room_overlay_shown", { map: "mirage" });
    await c.flush();
    const fetchMock = (globalThis as any).fetch as ReturnType<typeof vi.fn>;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://t.example/v1/events");
    const body = JSON.parse(init.body);
    expect(body.ext_version).toBe("0.1.0");
    expect(body.events[0].name).toBe("room_overlay_shown");
    expect(body.events[0].props.map).toBe("mirage");
    expect(typeof body.install_id).toBe("string");
    const id1 = body.install_id;
    await c.trackEvent("sw_started");
    await c.flush();
    const body2 = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body2.install_id).toBe(id1); // stable across flushes
  });

  it("heartbeat posts to /v1/heartbeat", async () => {
    const c = new TelemetryClient({ baseUrl: "https://t.example", extVersion: "0.1.0", isEnabled: ENABLED });
    await c.heartbeat();
    const [url] = ((globalThis as any).fetch as any).mock.calls[0];
    expect(url).toBe("https://t.example/v1/heartbeat");
  });

  it("fetchOnline returns null when baseUrl empty, parses when ok", async () => {
    const off = new TelemetryClient({ baseUrl: "", extVersion: "0.1.0", isEnabled: ENABLED });
    expect(await off.fetchOnline()).toBeNull();

    (globalThis as any).fetch = vi.fn(async () => ({ ok: true, json: async () => ({ online: 12, today: 80 }) }));
    const on = new TelemetryClient({ baseUrl: "https://t.example", extVersion: "0.1.0", isEnabled: ENABLED });
    expect(await on.fetchOnline()).toEqual({ online: 12, today: 80 });
  });
});

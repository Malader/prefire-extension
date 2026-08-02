import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_BACKEND_URL } from "../../src/shared/constants";

// BACKEND_FALLBACK_URLS is empty by default, so the failover behaviour is
// exercised against a fictional extra origin injected here.
const { FALLBACK_BASE } = vi.hoisted(() => ({
  FALLBACK_BASE: "https://fallback.example.test",
}));

vi.mock("../../src/shared/constants", async () => {
  const actual =
    await vi.importActual<typeof import("../../src/shared/constants")>(
      "../../src/shared/constants",
    );
  return { ...actual, BACKEND_FALLBACK_URLS: [FALLBACK_BASE] };
});

// chrome.storage.session stub backed by a plain object (same idiom as
// settings.test.ts): backend-api touches chrome only inside functions, so
// defining the global before the (dynamic) import is enough.
const sessionStore: Record<string, unknown> = {};

(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: {
    session: {
      async get(key: string) {
        return { [key]: sessionStore[key] };
      },
      async set(obj: Record<string, unknown>) {
        Object.assign(sessionStore, obj);
      },
    },
  },
};

/** Import a fresh copy of the module under test so its module-level sticky
 *  state does not leak between tests. */
async function freshApi() {
  vi.resetModules();
  return await import("../../src/background/backend-api");
}

function playerResponse(): Response {
  return new Response(JSON.stringify({ player_id: "p1", nickname: "kro" }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  for (const key of Object.keys(sessionStore)) delete sessionStore[key];
  vi.unstubAllGlobals();
});

describe("backend failover", () => {
  it("stays on the primary origin while it answers", async () => {
    const api = await freshApi();
    const fetchMock = vi.fn().mockResolvedValue(playerResponse());
    vi.stubGlobal("fetch", fetchMock);

    const got = await api.resolvePlayerByNickname(DEFAULT_BACKEND_URL, "kro");

    expect(got?.player_id).toBe("p1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0]).startsWith(DEFAULT_BACKEND_URL)).toBe(true);
  });

  it("fails over to the direct origin on a network error and sticks to it", async () => {
    const api = await freshApi();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).startsWith(DEFAULT_BACKEND_URL)) {
        throw new TypeError("Failed to fetch");
      }
      return playerResponse();
    });
    vi.stubGlobal("fetch", fetchMock);

    const got = await api.resolvePlayerByNickname(DEFAULT_BACKEND_URL, "kro");
    expect(got?.player_id).toBe("p1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]![0]).startsWith(FALLBACK_BASE)).toBe(true);

    // The next request goes straight to the fallback, no repeated stall on
    // the dead primary.
    await api.resolvePlayerByNickname(DEFAULT_BACKEND_URL, "kro");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2]![0]).startsWith(FALLBACK_BASE)).toBe(true);
  });

  it("fails over when the response body dies mid-stream", async () => {
    // A throttled connection looks exactly like this: the headers arrive with a
    // 200, and then the body freezes. Failover has to cover body consumption,
    // not just the handshake.
    const api = await freshApi();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).startsWith(DEFAULT_BACKEND_URL)) {
        const stalled = new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"partial'));
            controller.error(new TypeError("body stalled"));
          },
        });
        return new Response(stalled, {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return playerResponse();
    });
    vi.stubGlobal("fetch", fetchMock);

    const got = await api.resolvePlayerByNickname(DEFAULT_BACKEND_URL, "kro");
    expect(got?.player_id).toBe("p1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]![0]).startsWith(FALLBACK_BASE)).toBe(true);
  });

  it("treats an edge 52x as a failover trigger", async () => {
    const api = await freshApi();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).startsWith(DEFAULT_BACKEND_URL)) {
        return new Response("", { status: 522 });
      }
      return playerResponse();
    });
    vi.stubGlobal("fetch", fetchMock);

    const got = await api.resolvePlayerByNickname(DEFAULT_BACKEND_URL, "kro");
    expect(got?.player_id).toBe("p1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]![0]).startsWith(FALLBACK_BASE)).toBe(true);
  });

  it("does not fail over on an ordinary 404", async () => {
    const api = await freshApi();
    const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    const got = await api.resolvePlayerByNickname(DEFAULT_BACKEND_URL, "kro");
    expect(got).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never falls over from a Developer-zone override to production", async () => {
    const api = await freshApi();
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      api.resolvePlayerByNickname("http://127.0.0.1:8000", "kro"),
    ).rejects.toBeInstanceOf(TypeError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("remembers the working base across service-worker restarts", async () => {
    {
      const api = await freshApi();
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).startsWith(DEFAULT_BACKEND_URL)) {
          throw new TypeError("Failed to fetch");
        }
        return playerResponse();
      });
      vi.stubGlobal("fetch", fetchMock);
      await api.resolvePlayerByNickname(DEFAULT_BACKEND_URL, "kro");
    }

    // "Restart": a fresh module instance, same chrome.storage.session content.
    const api = await freshApi();
    const fetchMock = vi.fn().mockResolvedValue(playerResponse());
    vi.stubGlobal("fetch", fetchMock);

    await api.resolvePlayerByNickname(DEFAULT_BACKEND_URL, "kro");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0]).startsWith(FALLBACK_BASE)).toBe(true);
  });
});

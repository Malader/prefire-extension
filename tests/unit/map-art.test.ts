import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MAP_ART_STORAGE_KEY,
  normalizeMapArt,
  readMapArt,
  rememberMapArt,
} from "../../src/shared/map-art";

// Map art cache: a room downloads the pool's art from match/v2 and stores it as
// data: URIs (the settings page must not make network requests), and the
// settings draw the picker cards with it. FACEIT's pool rotates, so the cache
// keeps art alive between releases.

const CDN = "https://assets.faceit-cdn.net/third_party/games/g/assets/votables";
const DATA_JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==";

let store: Record<string, unknown>;
let setSpy: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn>;

/** A fetch response holding an image: blob → FileReader → data: URI. */
function imageResponse(bytes = 2048, type = "image/jpeg"): Response {
  return {
    ok: true,
    blob: async () => new Blob([new Uint8Array(bytes)], { type }),
  } as unknown as Response;
}

beforeEach(() => {
  store = {};
  setSpy = vi.fn(async (obj: Record<string, unknown>) => {
    Object.assign(store, obj);
  });
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: store[key] })),
        set: setSpy,
      },
    },
  });
  fetchMock = vi.fn(async () => imageResponse());
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("normalizeMapArt", () => {
  it("canonicalises map keys and admits only data: images", () => {
    expect(
      normalizeMapArt({
        "Dust II": DATA_JPEG,
        de_mirage: DATA_JPEG,
        // Links never enter the cache: the settings must not go to the network.
        de_nuke: `${CDN}/nuke.jpeg`,
        de_inferno: 42,
        "не карта": DATA_JPEG,
      }),
    ).toEqual({ de_dust2: DATA_JPEG, de_mirage: DATA_JPEG });
  });

  it("garbage instead of an object yields an empty cache", () => {
    expect(normalizeMapArt(null)).toEqual({});
    expect(normalizeMapArt(["a"])).toEqual({});
    expect(normalizeMapArt("de_mirage")).toEqual({});
  });
});

describe("rememberMapArt", () => {
  it("downloads the pool's covers and stores them as data: URIs", async () => {
    await rememberMapArt([
      { className: "de_mirage", image: `${CDN}/mirage.jpeg` },
      { className: "de_nuke", image: `${CDN}/nuke.jpeg` },
      { className: "de_train", image: null }, // no art, so nothing is downloaded
    ]);
    const art = await readMapArt();
    expect(Object.keys(art).sort()).toEqual(["de_mirage", "de_nuke"]);
    expect(art.de_mirage.startsWith("data:image/jpeg")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("what is already cached is not re-downloaded and storage is left alone", async () => {
    const pool = [{ className: "de_mirage", image: `${CDN}/mirage.jpeg` }];
    await rememberMapArt(pool);
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await rememberMapArt(pool); // the same pool on every room entry
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("an oversized response, or a non-image, is not cached", async () => {
    fetchMock.mockResolvedValueOnce(imageResponse(200_000));
    fetchMock.mockResolvedValueOnce(imageResponse(1024, "text/html"));
    await rememberMapArt([
      { className: "de_mirage", image: `${CDN}/huge.jpeg` },
      { className: "de_nuke", image: `${CDN}/notimage` },
    ]);
    expect(setSpy).not.toHaveBeenCalled();
    expect(await readMapArt()).toEqual({});
  });

  it("a network failure neither breaks the caller nor corrupts the cache", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await expect(
      rememberMapArt([{ className: "de_mirage", image: `${CDN}/m.jpeg` }]),
    ).resolves.toBeUndefined();
    expect(setSpy).not.toHaveBeenCalled();
  });

  it("a pool with no valid cover at all makes no network request", async () => {
    await rememberMapArt([{ className: "de_train" }, { className: "???", image: `${CDN}/x.jpeg` }]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setSpy).not.toHaveBeenCalled();
    expect(store[MAP_ART_STORAGE_KEY]).toBeUndefined();
  });

  it("broken storage does not break the caller", async () => {
    vi.stubGlobal("chrome", {
      storage: {
        local: {
          get: vi.fn(async () => {
            throw new Error("no storage");
          }),
          set: vi.fn(async () => {
            throw new Error("no storage");
          }),
        },
      },
    });
    await expect(
      rememberMapArt([{ className: "de_mirage", image: `${CDN}/m.jpeg` }]),
    ).resolves.toBeUndefined();
    expect(await readMapArt()).toEqual({});
  });
});

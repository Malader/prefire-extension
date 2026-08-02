import { describe, expect, it } from "vitest";
import { buildReplayUrl } from "../../src/render/replay-launcher";

describe("buildReplayUrl", () => {
  it("builds a viewer URL for a valid player + map", () => {
    const url = buildReplayUrl({
      backendBase: "http://127.0.0.1:8000/",
      player: "Nomad",
      map: "mirage",
    });
    expect(url).not.toBeNull();
    const u = new URL(url!);
    expect(u.pathname).toBe("/replay");
    expect(u.searchParams.get("player")).toBe("Nomad");
    expect(u.searchParams.get("map")).toBe("mirage");
    expect(u.searchParams.get("n")).toBe("5");
  });

  it("returns null when player is empty/whitespace", () => {
    expect(
      buildReplayUrl({ backendBase: "http://x", player: "  ", map: "mirage" }),
    ).toBeNull();
  });

  it("returns null when map is empty", () => {
    expect(
      buildReplayUrl({ backendBase: "http://x", player: "Nomad", map: "" }),
    ).toBeNull();
  });

  it("coerces n to a positive integer", () => {
    const url = buildReplayUrl({
      backendBase: "http://x",
      player: "Nomad",
      map: "mirage",
      n: 0,
    });
    expect(new URL(url!).searchParams.get("n")).toBe("1");

    const url2 = buildReplayUrl({
      backendBase: "http://x",
      player: "Nomad",
      map: "mirage",
      n: 7.9,
    });
    expect(new URL(url2!).searchParams.get("n")).toBe("7");
  });

  it("includes steam_id when provided", () => {
    const url = buildReplayUrl({
      backendBase: "http://x",
      player: "Nomad",
      map: "mirage",
      steamId: "STEAM_1",
    });
    expect(new URL(url!).searchParams.get("steam_id")).toBe("STEAM_1");
  });

  // A player who renamed on FACEIT keeps his old nickname in the backend DB, so
  // the URL must carry the immutable GUID whenever the caller knows it.
  it("prefers the FACEIT GUID over the nickname for the player param", () => {
    const url = buildReplayUrl({
      backendBase: "http://x",
      player: "brainr00t",
      playerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      map: "mirage",
    });
    expect(new URL(url!).searchParams.get("player")).toBe(
      "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    );
  });

  it("falls back to the nickname when the GUID is blank", () => {
    const url = buildReplayUrl({
      backendBase: "http://x",
      player: "Nomad",
      playerId: "   ",
      map: "mirage",
    });
    expect(new URL(url!).searchParams.get("player")).toBe("Nomad");
  });

  // The embedded viewer (profile and lobby) loads the replay with a cache
  // buster; an ordinary "open in a new tab" link carries neither parameter.
  it("appends embed=1 and the cache-buster only when asked", () => {
    const url = buildReplayUrl({
      backendBase: "http://x",
      player: "Nomad",
      map: "mirage",
      embed: true,
      cacheBust: "k3x9",
    });
    const u = new URL(url!);
    expect(u.searchParams.get("embed")).toBe("1");
    expect(u.searchParams.get("v")).toBe("k3x9");

    const plain = new URL(
      buildReplayUrl({ backendBase: "http://x", player: "Nomad", map: "mirage" })!,
    );
    expect(plain.searchParams.has("embed")).toBe(false);
    expect(plain.searchParams.has("v")).toBe(false);
  });

  it("builds the URL from the GUID alone when the nickname is empty", () => {
    const url = buildReplayUrl({
      backendBase: "http://x",
      player: "",
      playerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      map: "mirage",
    });
    expect(url).not.toBeNull();
    expect(new URL(url!).searchParams.get("player")).toBe(
      "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    );
  });
});

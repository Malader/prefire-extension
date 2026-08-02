import { describe, expect, it } from "vitest";
import { anyRadar, teamGrid, type ScoutPlayer } from "../../src/content/room/room-overlay";
import type { PlayerMapProfileResponse } from "../../src/shared/api-types";

// On a map switch, loadAllPlayers marks uncached players "loading" while their
// fetch is in flight. The team heatmap aggregators must not paint a player's
// PREVIOUS map's grids/radar during that window, only profiles whose status
// is "ok" (i.e. loaded for the currently selected map) may contribute.

function profileWithGrid(): PlayerMapProfileResponse {
  return {
    decoded_grids: {
      opening_grid_ct: { encoding: "sparse", shape: [2, 2], cells: [[0, 0, 3]], max: 3 },
    },
    radar: { width: 1024, height: 1024 },
  } as unknown as PlayerMapProfileResponse;
}

function player(status: ScoutPlayer["status"], profile: PlayerMapProfileResponse | null): ScoutPlayer {
  return {
    player_id: `pid-${status}`,
    nickname: `nick-${status}`,
    faction: "faction1",
    status,
    profile,
  };
}

describe("room overlay team aggregation — stale profiles are excluded", () => {
  it("teamGrid ignores a player whose profile is stale (status loading, old map's data)", () => {
    const state = {
      players: [player("loading", profileWithGrid())],
      phaseFamily: "opening" as const,
      side: "ct" as const,
    };
    expect(teamGrid(state, "faction1")).toBeNull();
  });

  it("teamGrid sums only players with status ok", () => {
    const state = {
      players: [player("ok", profileWithGrid()), player("loading", profileWithGrid())],
      phaseFamily: "opening" as const,
      side: "ct" as const,
    };
    const grid = teamGrid(state, "faction1");
    expect(grid).not.toBeNull();
    expect(grid!.cells[0]).toBe(3); // one contribution, not two
  });

  it("anyRadar skips radars attached to stale profiles", () => {
    expect(anyRadar({ players: [player("loading", profileWithGrid())] })).toBeNull();
    expect(anyRadar({ players: [player("ok", profileWithGrid())] })).not.toBeNull();
  });
});

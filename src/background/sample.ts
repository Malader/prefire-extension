import diagram from "../replay/board.svg?raw";
import type { GridPayload, PlayerMapProfileResponse, PublicMapsListResponse } from "../shared/api-types";

export const sampleMaps: PublicMapsListResponse = {
  maps: ["Ancient", "Anubis", "Dust2", "Inferno", "Mirage", "Nuke", "Overpass"].map((name) => ({
    name,
    has_radar: name === "Mirage",
  })),
};

export const sampleRadar = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(diagram);

function grid(cells: [number, number, number][]): GridPayload {
  return { shape: [24, 24], cells };
}

// Every player sees the same example. The report takes a map name and no account identifiers.
export function sampleProfile(map: string): PlayerMapProfileResponse {
  if (map !== "Mirage") throw new Error("PROFILE_NOT_FOUND");
  return {
    profile_status: "ready",
    pending_matches: 0,
    matches_used: 20,
    window_size: 20,
    confidence_score: 0.8,
    aggression_profile: { opening_aggression_rate: 0.42 },
    opening_top_zones: { A: 0.5, Mid: 0.3, B: 0.2 },
    radar: { width: 512, height: 512 },
    decoded_grids: {
      opening_grid_ct: grid([
        [19, 9, 12],
        [18, 10, 7],
        [18, 11, 9],
        [17, 12, 4],
        [18, 13, 6],
        [17, 14, 4],
      ]),
      opening_grid_t: grid([
        [3, 20, 10],
        [4, 20, 6],
        [3, 18, 8],
        [4, 17, 5],
        [3, 16, 6],
        [3, 14, 4],
      ]),
      mid_grid_ct: grid([
        [15, 8, 7],
        [14, 8, 12],
        [14, 7, 5],
        [15, 6, 6],
        [17, 14, 9],
        [15, 14, 4],
      ]),
      mid_grid_t: grid([
        [7, 20, 8],
        [10, 20, 6],
        [12, 20, 10],
        [12, 19, 7],
        [6, 14, 8],
        [6, 12, 5],
      ]),
      late_grid_ct: grid([
        [14, 18, 8],
        [14, 17, 10],
        [14, 16, 6],
        [8, 4, 8],
        [6, 4, 4],
        [5, 4, 6],
      ]),
      late_grid_t: grid([
        [13, 19, 9],
        [14, 18, 10],
        [14, 16, 6],
        [6, 6, 7],
        [6, 5, 11],
        [7, 4, 7],
      ]),
    },
  };
}

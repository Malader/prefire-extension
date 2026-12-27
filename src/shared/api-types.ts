export interface GridPayload {
  shape: [number, number];
  cells: Array<[number, number, number]>;
}

export interface RadarTransformPayload {
  width: number;
  height: number;
}

export interface ZoneFrequencyResponse {
  name: string;
  frequency: number;
  count: number;
}

export type ProfileStatus = "ready" | "building" | "empty";

export interface PlayerMapProfileResponse {
  profile_status: ProfileStatus;
  pending_matches: number | null;
  matches_used: number;
  window_size: number;
  opening_top_zones: Record<string, unknown>;
  aggression_profile: Record<string, unknown>;
  confidence_score: number | string;
  last_match_at?: string | null;
  decoded_grids?: Record<string, GridPayload | null> | null;
  radar?: RadarTransformPayload | null;
}

export interface PublicMapSummary {
  name: string;
  has_radar: boolean;
}

export interface PublicMapsListResponse {
  maps: PublicMapSummary[];
}

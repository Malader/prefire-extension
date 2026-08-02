// TypeScript types describing the backend's JSON responses. This file is the
// full contract between the extension and the server: everything the extension
// can receive is declared here.

// ---------- Grid + radar ----------

export type GridEncoding = "sparse" | "dense_b64";

export interface GridPayload {
  schema_version: string; // "1"
  encoding: GridEncoding;
  shape: [number, number]; // [rows, cols]
  dtype: "uint16";
  max: number;
  total: number;
  /** Present when encoding === "sparse", list of [row, col, value] triplets. */
  cells?: Array<[number, number, number]> | null;
  /** Present when encoding === "dense_b64", base64-encoded little-endian uint16 buffer. */
  data?: string | null;
}

export interface RadarTransformPayload {
  origin_x: number;
  origin_y: number;
  scale: number;
  width: number;
  height: number;
  image_url: string;
}

// ---------- Reports ----------

export interface BuildPreMatchReportRequest {
  map_name: string;
  enemy_player_ids: string[];
  force_refresh?: boolean;
  include_grids?: boolean;
}

export interface ZoneFrequencyResponse {
  name: string;
  frequency: number;
  count: number;
}

export interface PlayerCardResponse {
  player_id: string;
  nickname?: string | null;
  country?: string | null;
  map_name: string;
  has_profile: boolean;
  matches_used: number;
  window_size: number;
  data_quality: string;
  confidence_score: number;
  summary_short: string;
  summary_long: string;
  opening_aggression_rate: number;
  aggression_rate: number;
  top_opening_zones: ZoneFrequencyResponse[];
  top_opening_routes: ZoneFrequencyResponse[];
  top_contact_zones: ZoneFrequencyResponse[];
  warnings: string[];
  opening_heatmap_path?: string | null;
  heatmap_assets: Record<string, unknown>;
  last_match_at?: string | null;
  updated_at?: string | null;
  decoded_grids?: Record<string, GridPayload | null> | null;
}

export interface TeamSummaryResponse {
  risks: string[];
  patterns: string[];
  quality_warnings: string[];
  high_confidence_players: string[];
  low_confidence_players: string[];
  focus_points: string[];
}

export interface PreMatchReportPayload {
  schema_version: string;
  report_version: string;
  map_name: string;
  enemy_player_ids: string[];
  generated_at?: string | null;
  expires_at?: string | null;
  ttl_seconds: number;
  cache_key: string;
  profiles_available: number;
  profiles_missing: number;
  warnings: string[];
  team_summary: TeamSummaryResponse;
  players: PlayerCardResponse[];
  report_id?: string | null;
  radar?: RadarTransformPayload | null;
}

export interface BuildPreMatchReportResponse {
  report_id: string;
  cache_hit: boolean;
  html_available: boolean;
  html_path?: string | null;
  report: PreMatchReportPayload;
}

// ---------- Player profile ----------

/**
 * Read-time profile status. The endpoint always returns HTTP 200 and assembles
 * the profile on read, so a missing profile is a first-class status here rather
 * than a 404:
 *   - "ready", a full sample, with complete data.
 *   - "building", demos are still being collected and parsed. Either a small
 *                  sample is already present and drawn, or nothing yet.
 *   - "empty", genuinely no data, which is also the shape returned for a
 *                  player who has opted out. The only case that should read as
 *                  "no data".
 */
export type ProfileStatus = "ready" | "building" | "empty";

// Note: confidence_score arrives as a JSON string (e.g. "0.44", "0"); callers
// coerce via Number(). Pydantic Decimal on the backend.
export interface PlayerMapProfileResponse {
  player_id: string;
  map_name: string;
  /** Read-time status; drives the honest "building vs empty" UI. */
  profile_status: ProfileStatus;
  /** Player's demos still in-flight for parsing; null for empty/opt-out. */
  pending_matches: number | null;
  matches_used: number;
  window_size: number;
  // grids: dict[str, GridMetadataResponse], metadata only; opaque to extension MVP.
  grids: Record<string, unknown>;
  opening_top_zones: Record<string, unknown>;
  opening_routes: Record<string, unknown>;
  aggression_profile: Record<string, unknown>;
  rotation_profile: Record<string, unknown>;
  contact_profile: Record<string, unknown>;
  death_profile: Record<string, unknown>;
  quality_details: Record<string, unknown>;
  heatmap_assets: Record<string, unknown>;
  summary_short: string;
  summary_long: string;
  confidence_score: number | string;
  data_quality: string;
  last_match_at?: string | null;
  updated_at: string;
  profile_version: string;
  warnings: string[];
  decoded_grids?: Record<string, GridPayload | null> | null;
  radar?: RadarTransformPayload | null;
}

// ---------- Public maps ----------

export interface PublicMapSummary {
  name: string;
  has_radar: boolean;
}

export interface PublicMapsListResponse {
  maps: PublicMapSummary[];
}

export interface MapBounds {
  min_x: number;
  max_x: number;
  min_y: number;
  max_y: number;
  min_z?: number | null;
  max_z?: number | null;
}

export interface PublicMapRadarConfigResponse {
  radar: RadarTransformPayload;
  world_bounds: MapBounds;
}

import { num, parseLifetimeBlock, type LifetimeStats } from "./faceit-stats";

export interface SteamFaceitStats extends LifetimeStats {
  adr?: number | null;
  hs?: number | null;
  kr?: number | null;
}

export function isFaceitPlayerId(raw: unknown): raw is string {
  return typeof raw === "string" && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(raw);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function metric(raw: unknown, max = Number.MAX_SAFE_INTEGER): number | null {
  if (typeof raw === "string" && !/^\d+(?:\.\d+)?$/.test(raw.trim())) return null;
  const value = num(raw);
  return value !== null && value >= 0 && value <= max ? value : null;
}

function count(raw: unknown): number | null {
  const value = metric(raw);
  return Number.isSafeInteger(value) ? value : null;
}

export function parseSteamStats(raw: unknown, playerId: string): SteamFaceitStats | null {
  if (!isFaceitPlayerId(playerId) || !isRecord(raw)) return null;
  const data = raw.payload ?? raw;
  if (!isRecord(data) || !isRecord(data.lifetime)) return null;
  const stats = data.lifetime;
  const id = stats._id;
  if (
    !isRecord(id) ||
    !isFaceitPlayerId(id.playerId) ||
    id.playerId.toLowerCase() !== playerId.toLowerCase()
  )
    return null;
  if (id.game !== undefined && id.game !== "cs2") return null;
  if (id.gameId !== undefined && id.gameId !== "cs2") return null;
  const matches = count(stats.m1);
  if (matches === null) return null;
  const wins = count(stats.m2);
  const winrate =
    metric(stats.k6, 100) ??
    (wins !== null && matches > 0 && wins <= matches ? (100 * wins) / matches : null);

  const lifetime = parseLifetimeBlock({
    m1: matches,
    k1: metric(stats.k1),
    k5: metric(stats.k5),
    k6: winrate,
  });
  if (!lifetime) return null;
  const kills = count(stats.m21);
  const rounds = count(stats.m20);
  const kr =
    kills !== null && rounds !== null && rounds > 0 ? Math.round((kills / rounds) * 100) / 100 : null;
  return { ...lifetime, adr: metric(stats.k17), hs: metric(stats.k8, 100), kr };
}

export const MAP_MESSAGE_PORT = "prefire.mapMessages";

export interface PickerMap {
  className: string;
  label: string;
  image?: string;
}
const ART_DIR = "/maps";
export const PICKER_MAPS: readonly PickerMap[] = [
  { className: "de_ancient", label: "Ancient", image: `${ART_DIR}/de_ancient.jpg` },
  { className: "de_anubis", label: "Anubis", image: `${ART_DIR}/de_anubis.jpg` },
  { className: "de_cache", label: "Cache", image: `${ART_DIR}/de_cache.jpg` },
  { className: "de_dust2", label: "Dust II", image: `${ART_DIR}/de_dust2.jpg` },
  { className: "de_inferno", label: "Inferno", image: `${ART_DIR}/de_inferno.jpg` },
  { className: "de_mirage", label: "Mirage", image: `${ART_DIR}/de_mirage.jpg` },
  { className: "de_nuke", label: "Nuke", image: `${ART_DIR}/de_nuke.jpg` },
  { className: "de_overpass", label: "Overpass" },
  { className: "de_train", label: "Train" },
  { className: "de_vertigo", label: "Vertigo" },
] as const;

export const PICKER_MESSAGE_MAX = 100;

function squash(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

const ALIASES: Record<string, string> = Object.fromEntries(
  PICKER_MAPS.flatMap((m) => [
    [squash(m.className), m.className],
    [squash(m.className.replace(/^de_/i, "")), m.className],
    [squash(m.label), m.className],
  ]),
);

const CANONICAL = new Set(PICKER_MAPS.map((m) => m.className));

export function normalizePickerMapKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (!t) return null;
  const lower = t.toLowerCase();
  if (CANONICAL.has(lower)) return lower;
  const alias = squash(t);
  return Object.hasOwn(ALIASES, alias) ? ALIASES[alias] : null;
}

export function normalizePositionMapMessages(raw: unknown): Record<string, string> {
  return patchMapMessages({}, raw);
}

// An omitted map keeps its message. An explicit blank clears only that map.
export function patchMapMessages(
  current: Record<string, string>,
  changes: unknown,
): Record<string, string> {
  const messages = { ...current };
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return messages;
  for (const [map, value] of Object.entries(changes)) {
    const key = normalizePickerMapKey(map);
    if (!key || typeof value !== "string") continue;
    const message = value.trim().slice(0, PICKER_MESSAGE_MAX);
    if (message) messages[key] = message;
    else delete messages[key];
  }
  return messages;
}

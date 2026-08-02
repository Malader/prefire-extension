/**
 * Maps for the quick position picker: the list plus name canonicalisation. A
 * message is keyed by the canonical className (`de_mirage`), and user input or
 * DOM text ("Dust II", "dust2", "de_dust2") is reduced to it through an alias
 * table.
 *
 * A shared module with no DOM and no chrome.* use: the options page (rendering
 * the fields), the background (normalising settings) and the room script
 * (detecting the pick) all use it.
 */

export interface PickerMap {
  className: string;
  label: string;
  /** The map's cover: FACEIT votable art, BUNDLED with the extension
   *  (public/maps/*.jpg, around 9 KB each). The settings page is shown both
   *  inside an iframe on faceit.com and in the toolbar popup, so it must make no
   *  third-party requests (see the header of options.css: fonts and the chevron
   *  are inlined for the same reason), which keeps it working offline and
   *  without pinging anyone else's CDN. Absent for maps outside FACEIT's
   *  current pool, since FACEIT serves no art for those. */
  image?: string;
}

/** A root-absolute path inside the extension, so it resolves identically from
 *  options.html and from the popup. */
const ART_DIR = "/maps";

export const PICKER_MAPS: readonly PickerMap[] = [
  { className: "de_ancient", label: "Ancient", image: `${ART_DIR}/de_ancient.jpg` },
  { className: "de_anubis", label: "Anubis", image: `${ART_DIR}/de_anubis.jpg` },
  { className: "de_cache", label: "Cache", image: `${ART_DIR}/de_cache.jpg` },
  { className: "de_dust2", label: "Dust II", image: `${ART_DIR}/de_dust2.jpg` },
  { className: "de_inferno", label: "Inferno", image: `${ART_DIR}/de_inferno.jpg` },
  { className: "de_mirage", label: "Mirage", image: `${ART_DIR}/de_mirage.jpg` },
  { className: "de_nuke", label: "Nuke", image: `${ART_DIR}/de_nuke.jpg` },
  // These maps stay in the list ONLY for name canonicalisation, so pick
  // detection still recognises them, but they get no cards: they are not in
  // FACEIT's pool.
  { className: "de_overpass", label: "Overpass" },
  { className: "de_train", label: "Train" },
  { className: "de_vertigo", label: "Vertigo" },
] as const;

/** Maximum message length, truncated during normalisation. */
export const PICKER_MESSAGE_MAX = 100;

function squash(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

const ALIASES: Record<string, string> = Object.fromEntries(
  PICKER_MAPS.flatMap((m) => [
    [squash(m.className), m.className],
    [squash(m.className.replace(/^de_/i, "")), m.className],
    [squash(m.label), m.className],
  ]),
);

const CANONICAL = new Set(PICKER_MAPS.map((m) => m.className));

/** "Dust II" / "dust2" / "DE_DUST2" → "de_dust2"; an unknown name → null.
 *  Only maps from PICKER_MAPS: an arbitrary de_* does NOT pass, otherwise the
 *  settings would accumulate orphan keys outside the canonical model. */
export function normalizePickerMapKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (!t) return null;
  const lower = t.toLowerCase();
  if (CANONICAL.has(lower)) return lower;
  return ALIASES[squash(t)] ?? null;
}

/** Normalise the message map: canonical keys, trimming and truncation to
 *  PICKER_MESSAGE_MAX, with empties dropped. */
export function normalizePositionMapMessages(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = normalizePickerMapKey(k);
    if (!key || typeof v !== "string") continue;
    const msg = v.trim().slice(0, PICKER_MESSAGE_MAX);
    if (msg) out[key] = msg;
  }
  return out;
}

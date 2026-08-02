/**
 * Cache of map cover art, shared between the content scripts and the settings
 * page.
 *
 * The bundled PICKER_MAPS set covers FACEIT's current pool, but that pool
 * rotates: some maps have already dropped out and may return tomorrow with new
 * art. So when a room sees the pool, it fetches the covers THERE, on
 * faceit.com, where the image is already in the browser cache anyway, and
 * stores them in chrome.storage.local as data: URIs. The settings page then
 * draws its cards from the union of bundled and seen art.
 *
 * data: URIs specifically, not links: the settings page runs both inside an
 * iframe on faceit.com and in the toolbar popup, and must make NO third-party
 * requests at all (fonts and the chevron are inlined for the same reason).
 * Otherwise opening the settings would expose the user's IP to someone else's
 * CDN and would break offline.
 */

import { normalizePickerMapKey } from "./picker-maps";

export const MAP_ART_STORAGE_KEY = "prefire.mapArt.v1";

/** Comfortably larger than FACEIT's pool, to bound growth across rotations. */
const MAP_ART_MAX = 40;
/** Size ceiling for a single cover in the cache. */
const MAX_ART_BYTES = 120_000;

export type MapArt = Record<string, string>;

function isDataImage(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.startsWith("data:image/") &&
    v.length <= MAX_ART_BYTES * 2
  );
}

/** Sanitise whatever came out of storage: canonical map keys and data: images
 *  only, and no more than MAP_ART_MAX entries. */
export function normalizeMapArt(raw: unknown): MapArt {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: MapArt = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = normalizePickerMapKey(k);
    if (!key || !isDataImage(v)) continue;
    out[key] = v;
    if (Object.keys(out).length >= MAP_ART_MAX) break;
  }
  return out;
}

export async function readMapArt(): Promise<MapArt> {
  try {
    const got = await chrome.storage.local.get(MAP_ART_STORAGE_KEY);
    return normalizeMapArt((got as Record<string, unknown>)?.[MAP_ART_STORAGE_KEY]);
  } catch {
    return {};
  }
}

/** Fetch a cover and turn it into a data: URI. Called ONLY from a room, on
 *  faceit.com, where the image is already in the browser cache, so this costs
 *  no separate trip to the network. */
async function toDataImage(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size > MAX_ART_BYTES || !blob.type.startsWith("image/")) return null;
    const data = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    return isDataImage(data) ? data : null;
  } catch {
    return null;
  }
}

/**
 * Remember covers that are not in the cache yet. Writes ONLY on a real change
 * and fetches only what is MISSING; otherwise every room entry would hit the
 * network and storage for nothing.
 */
export async function rememberMapArt(
  pool: ReadonlyArray<{ className: string; image?: string | null }>,
): Promise<void> {
  let current: MapArt;
  try {
    current = await readMapArt();
  } catch {
    return;
  }
  const missing: Array<{ key: string; url: string }> = [];
  for (const m of pool) {
    const key = normalizePickerMapKey(m.className);
    if (!key || current[key]) continue;
    const url = m.image;
    if (typeof url === "string" && url.startsWith("https://")) missing.push({ key, url });
  }
  if (missing.length === 0) return;

  const fresh: MapArt = {};
  for (const { key, url } of missing) {
    const data = await toDataImage(url);
    if (data) fresh[key] = data;
  }
  if (Object.keys(fresh).length === 0) return;
  try {
    await chrome.storage.local.set({
      [MAP_ART_STORAGE_KEY]: normalizeMapArt({ ...current, ...fresh }),
    });
  } catch {
    /* without storage, the bundled art simply stays */
  }
}

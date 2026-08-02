import { sendMessage } from "../shared/messaging";

// map_name → in-flight/resolved data-URL promise. Caching the promise (not the
// string) dedupes concurrent loads for the same map onto a single fetch.
const cache = new Map<string, Promise<string>>();

async function fetchRadarDataUrl(map_name: string): Promise<string> {
  const res = await sendMessage<string>({
    kind: "fetch_radar_image",
    map_name,
  });
  if (!res.ok) {
    throw new Error(res.error);
  }
  if (typeof res.data !== "string" || res.data.length === 0) {
    throw new Error(`radar image for "${map_name}" is empty`);
  }
  return res.data;
}

/**
 * Fetch (and cache) the radar PNG for a map via the background service worker.
 * Returns a decoded HTMLImageElement ready for compositing onto a canvas.
 */
export async function loadRadarImage(map_name: string): Promise<HTMLImageElement> {
  let pending = cache.get(map_name);
  if (!pending) {
    pending = fetchRadarDataUrl(map_name);
    cache.set(map_name, pending);
    // A failed or empty load is not memoised, so the next call retries.
    pending.catch(() => {
      if (cache.get(map_name) === pending) cache.delete(map_name);
    });
  }
  const dataUrl = await pending;
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  return img;
}

export function clearRadarCache(): void {
  cache.clear();
}

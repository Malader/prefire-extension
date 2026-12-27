import { sendMessage } from "../shared/messaging";

// Concurrent views share the same data URL. Each owns its decoded image.
const cache = new Map<string, Promise<string>>();

async function fetchRadarDataUrl(mapName: string): Promise<string> {
  const res = await sendMessage({
    kind: "fetch_radar_image",
    map_name: mapName,
  });
  if (!res.ok) {
    throw new Error(res.error);
  }
  if (typeof res.data !== "string" || res.data.length === 0) {
    throw new Error(`radar image for "${mapName}" is empty`);
  }
  return res.data;
}

export async function loadRadarImage(mapName: string): Promise<HTMLImageElement> {
  let pending = cache.get(mapName);
  if (!pending) {
    pending = fetchRadarDataUrl(mapName);
    cache.set(mapName, pending);
    pending.catch(() => {
      if (cache.get(mapName) === pending) cache.delete(mapName);
    });
  }
  const dataUrl = await pending;
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  return img;
}

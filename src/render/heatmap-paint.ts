import type { DecodedGrid } from "./grid-decoder";
import type { RadarTransformPayload } from "../shared/api-types";
import { renderHeatmap, type ColorRamp } from "./heatmap-canvas";
import { loadRadarImage } from "./radar-loader";

export interface HeatLayer {
  grid: DecodedGrid;
  ramp: ColorRamp;
  alpha?: number;
}

export async function paintHeatmap(
  canvas: HTMLCanvasElement,
  mapName: string,
  radar: RadarTransformPayload,
  layers: HeatLayer[],
): Promise<boolean> {
  // Resizing clears the canvas immediately. Keep its previous image visible during decoding.
  const ghost = makeHeatGhost(canvas);
  canvas.width = radar.width;
  canvas.height = radar.height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    fadeHeatGhost(ghost);
    return false;
  }
  try {
    const img = await loadRadarImage(mapName);
    ctx.drawImage(img, 0, 0, radar.width, radar.height);
    for (const layer of layers) {
      renderHeatmap(ctx, layer.grid, {
        width: radar.width,
        height: radar.height,
        colorRamp: layer.ramp,
        alpha: layer.alpha,
      });
    }
    canvas.classList.add("painted");
    return true;
  } catch (e) {
    console.warn("[prefire] heatmap render failed:", e);
    return false;
  } finally {
    fadeHeatGhost(ghost);
  }
}

function makeHeatGhost(canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  const wrap = canvas.parentElement;
  if (!wrap || !canvas.classList.contains("painted") || canvas.width === 0) return null;
  wrap.querySelectorAll(".heat-ghost").forEach((g) => g.remove());

  const ghost = document.createElement("canvas");
  ghost.width = canvas.width;
  ghost.height = canvas.height;
  ghost.className = "heat-ghost";
  try {
    ghost.getContext("2d")?.drawImage(canvas, 0, 0);
  } catch {
    return null;
  }
  wrap.appendChild(ghost);
  return ghost;
}

function fadeHeatGhost(ghost: HTMLCanvasElement | null): void {
  if (!ghost) return;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => ghost.classList.add("fade"));
  });
  ghost.addEventListener("transitionend", () => ghost.remove(), { once: true });
  // Reduced motion can suppress transitionend.
  window.setTimeout(() => ghost.remove(), 700);
}

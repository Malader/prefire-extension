import type { DecodedGrid } from "./grid-decoder";

export type ColorRamp = "ct" | "t" | "combined";

export interface RenderOptions {
  width: number;
  height: number;
  alpha?: number; // base alpha for cells (default 0.6)
  colorRamp?: ColorRamp;
}

/**
 * Paint a decoded grid as a readable heatmap.
 *
 * Aggregated profiles concentrate huge counts in the spawn cells (every round
 * starts there), so naive `value / max` normalisation makes routes invisible,
 * the map degrades into "dots on spawn". Instead we:
 *   - normalise against the 95th percentile of non-zero cells (spawn spikes
 *     clamp to 1 instead of stretching the ramp),
 *   - apply a sqrt curve to lift mid-tones (perceptual, like the inspector),
 *   - keep an alpha floor so sparse route cells stay visible,
 *   - draw a blurred glow pass + a sharp core pass (matches the inspect_demo
 *     SVG look). When ctx.filter is unavailable (tests/happy-dom) we fall back
 *     to the single sharp pass.
 */
export function renderHeatmap(
  ctx: CanvasRenderingContext2D,
  grid: DecodedGrid,
  opts: RenderOptions,
): void {
  const [rows, cols] = grid.shape;
  if (rows === 0 || cols === 0) return;
  const cellW = opts.width / cols;
  const cellH = opts.height / rows;
  const baseAlpha = opts.alpha ?? 0.6;
  const ramp: ColorRamp = opts.colorRamp ?? "combined";

  const nonzero: number[] = [];
  for (let i = 0; i < grid.cells.length; i++) {
    const v = grid.cells[i];
    if (v > 0) nonzero.push(v);
  }
  if (nonzero.length === 0) return;
  nonzero.sort((a, b) => a - b);
  const p95 = nonzero[Math.min(nonzero.length - 1, Math.floor(nonzero.length * 0.95))];
  const ref = Math.max(1, p95);

  // Glow pass only where ctx.filter is a real string property (browsers).
  const filterCapable = typeof (ctx as { filter?: unknown }).filter === "string";
  const passes: Array<{ blur: number; alphaScale: number }> = filterCapable
    ? [
        { blur: Math.max(2, cellW * 0.9), alphaScale: 0.55 },
        { blur: 0, alphaScale: 0.85 },
      ]
    : [{ blur: 0, alphaScale: 1 }];

  for (const pass of passes) {
    if (filterCapable) {
      ctx.filter = pass.blur > 0 ? `blur(${pass.blur}px)` : "none";
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = grid.cells[r * cols + c];
        if (v === 0) continue;
        const t = Math.sqrt(Math.min(1, v / ref));
        ctx.fillStyle = colorFor(t, ramp);
        // Alpha floor keeps single-visit route cells legible next to the
        // spawn cluster instead of vanishing at ~0.01 alpha.
        ctx.globalAlpha = baseAlpha * pass.alphaScale * (0.18 + 0.82 * t);
        ctx.fillRect(c * cellW, r * cellH, cellW, cellH);
      }
    }
  }
  if (filterCapable) ctx.filter = "none";
  ctx.globalAlpha = 1;
}

function colorFor(intensity: number, ramp: ColorRamp): string {
  // Coarse one-dimensional color ramps; intensity arrives sqrt-normalised.
  if (ramp === "ct") {
    return `rgb(56, ${(56 + intensity * 140) | 0}, 248)`;
  }
  if (ramp === "t") {
    return `rgb(251, ${(146 - intensity * 70) | 0}, 60)`;
  }
  return `rgb(${(56 + intensity * 199) | 0}, 200, 50)`;
}

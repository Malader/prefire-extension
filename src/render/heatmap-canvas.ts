import type { DecodedGrid } from "./grid-decoder";

export type ColorRamp = "ct" | "t" | "combined";

export interface RenderOptions {
  width: number;
  height: number;
  alpha?: number;
  colorRamp?: ColorRamp;
}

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
  for (const count of grid.cells) {
    if (count > 0) nonzero.push(count);
  }
  if (nonzero.length === 0) return;
  nonzero.sort((a, b) => a - b);

  // Clip unusually dense cells so quieter areas stay visible on the same scale.
  const p95 = nonzero[Math.floor(nonzero.length * 0.95)];
  const scale = Math.max(1, p95);
  const filterCapable = typeof ctx.filter === "string";

  const passes: Array<{
    blur: number;
    alphaScale: number;
  }> = filterCapable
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
        const count = grid.cells[r * cols + c];
        if (count === 0) continue;
        const intensity = Math.sqrt(Math.min(1, count / scale));
        ctx.fillStyle = colorFor(intensity, ramp);
        ctx.globalAlpha = baseAlpha * pass.alphaScale * (0.18 + 0.82 * intensity);
        ctx.fillRect(c * cellW, r * cellH, cellW, cellH);
      }
    }
  }
  if (filterCapable) ctx.filter = "none";
  ctx.globalAlpha = 1;
}

function colorFor(intensity: number, ramp: ColorRamp): string {
  if (ramp === "ct") {
    return `rgb(56, ${(56 + intensity * 140) | 0}, 248)`;
  }
  if (ramp === "t") {
    return `rgb(251, ${(146 - intensity * 70) | 0}, 60)`;
  }
  return `rgb(${(56 + intensity * 199) | 0}, 200, 50)`;
}

import type { DecodedGrid } from "../../render/grid-decoder";

export function sumGrids(grids: DecodedGrid[]): DecodedGrid | null {
  const valid = grids.filter((g) => g && g.shape[0] > 0 && g.shape[1] > 0);
  if (valid.length === 0) return null;
  const [rows, cols] = valid[0].shape;
  const out = new Uint16Array(rows * cols);
  for (const g of valid) {
    if (g.shape[0] !== rows || g.shape[1] !== cols) continue;
    const n = Math.min(g.cells.length, out.length);
    for (let i = 0; i < n; i++) {
      out[i] = Math.min(65535, out[i] + g.cells[i]);
    }
  }
  let max = 0;
  for (let i = 0; i < out.length; i++) if (out[i] > max) max = out[i];
  return { shape: [rows, cols], cells: out, max };
}

const LEVEL_ELO_FLOORS = [1, 501, 751, 901, 1051, 1201, 1351, 1531, 1751, 2001] as const;

export function levelForElo(elo: number): number {
  let level = 1;
  for (let i = 0; i < LEVEL_ELO_FLOORS.length; i++) {
    if (elo >= LEVEL_ELO_FLOORS[i]) level = i + 1;
  }
  return level;
}

import type { GridPayload } from "../shared/api-types";

export interface DecodedGrid {
  shape: [number, number];
  cells: Uint16Array;
  max: number;
}

export function decodeGrid(payload: GridPayload): DecodedGrid {
  const [rows, cols] = payload.shape;
  const cells = new Uint16Array(rows * cols);
  for (const [row, col, count] of payload.cells) {
    cells[row * cols + col] = count;
  }
  return { shape: [rows, cols], cells, max: Math.max(...cells) };
}

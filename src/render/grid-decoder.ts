import type { GridPayload } from "../shared/api-types";

export interface DecodedGrid {
  shape: [number, number]; // [rows, cols]
  cells: Uint16Array; // row-major, length = rows * cols
  max: number;
}

/**
 * Decode a server-side GridPayload into a flat Uint16Array suitable for direct
 * iteration in heatmap renderers. Both encodings the backend can send are
 * supported:
 *   - "sparse", list of [row, col, value] triplets, used for sparse grids
 *   - "dense_b64", base64-encoded little-endian uint16 buffer, used otherwise
 *
 * Throws if the payload is malformed (missing the field appropriate for its encoding).
 */
export function decodeGrid(payload: GridPayload): DecodedGrid {
  const [rows, cols] = payload.shape;
  if (payload.encoding === "dense_b64") {
    if (typeof payload.data !== "string") {
      throw new Error("dense_b64 grid missing `data` field");
    }
    const bin = atob(payload.data);
    if (bin.length !== rows * cols * 2) {
      throw new Error(
        `dense_b64 grid length mismatch: got ${bin.length} bytes, expected ${rows * cols * 2}`,
      );
    }
    const buf = new ArrayBuffer(bin.length);
    const view = new Uint8Array(buf);
    for (let i = 0; i < bin.length; i++) {
      view[i] = bin.charCodeAt(i);
    }
    // Server encodes uint16 little-endian (`<u2`); decode explicitly so the
    // result is correct regardless of host endianness.
    const dv = new DataView(buf);
    const cells = new Uint16Array(rows * cols);
    for (let i = 0; i < cells.length; i++) {
      cells[i] = dv.getUint16(i * 2, true);
    }
    return {
      shape: [rows, cols],
      cells,
      max: payload.max,
    };
  }
  // sparse
  const cells = new Uint16Array(rows * cols);
  if (payload.cells) {
    for (const triplet of payload.cells) {
      const [r, c, v] = triplet;
      if (r < 0 || r >= rows || c < 0 || c >= cols) continue; // skip out-of-bounds
      cells[r * cols + c] = v;
    }
  }
  return { shape: [rows, cols], cells, max: payload.max };
}

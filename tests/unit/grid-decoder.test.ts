import { describe, expect, it } from "vitest";
import { decodeGrid } from "../../src/render/grid-decoder";
import type { GridPayload } from "../../src/shared/api-types";

function buildDenseB64(rows: number, cols: number, fill: (r: number, c: number) => number): string {
  const buf = new ArrayBuffer(rows * cols * 2);
  const view = new Uint16Array(buf);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      view[r * cols + c] = fill(r, c);
    }
  }
  // base64 encode the uint8 view of the same buffer.
  const u8 = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
  return btoa(bin);
}

describe("decodeGrid", () => {
  it("decodes sparse encoding", () => {
    const payload: GridPayload = {
      schema_version: "1",
      encoding: "sparse",
      shape: [3, 4],
      dtype: "uint16",
      max: 7,
      total: 10,
      cells: [
        [0, 0, 5],
        [1, 2, 7],
        [2, 3, 3],
      ],
    };
    const decoded = decodeGrid(payload);
    expect(decoded.shape).toEqual([3, 4]);
    expect(decoded.cells.length).toBe(12);
    expect(decoded.cells[0 * 4 + 0]).toBe(5);
    expect(decoded.cells[1 * 4 + 2]).toBe(7);
    expect(decoded.cells[2 * 4 + 3]).toBe(3);
    // unset cells are zero
    expect(decoded.cells[0 * 4 + 1]).toBe(0);
    expect(decoded.max).toBe(7);
  });

  it("decodes sparse with no cells field as all-zero", () => {
    const payload: GridPayload = {
      schema_version: "1",
      encoding: "sparse",
      shape: [2, 2],
      dtype: "uint16",
      max: 0,
      total: 0,
    };
    const decoded = decodeGrid(payload);
    expect(decoded.cells).toEqual(new Uint16Array([0, 0, 0, 0]));
  });

  it("decodes dense_b64 encoding round-trip", () => {
    const data = buildDenseB64(2, 3, (r, c) => r * 10 + c);
    const payload: GridPayload = {
      schema_version: "1",
      encoding: "dense_b64",
      shape: [2, 3],
      dtype: "uint16",
      max: 12,
      total: 6 * 5,
      data,
    };
    const decoded = decodeGrid(payload);
    expect(Array.from(decoded.cells)).toEqual([0, 1, 2, 10, 11, 12]);
    expect(decoded.shape).toEqual([2, 3]);
  });

  it("throws when dense_b64 lacks data", () => {
    const payload: GridPayload = {
      schema_version: "1",
      encoding: "dense_b64",
      shape: [1, 1],
      dtype: "uint16",
      max: 0,
      total: 0,
    };
    expect(() => decodeGrid(payload)).toThrow();
  });

  it("throws when dense_b64 byte length does not match shape", () => {
    // 2x3 → expects 12 bytes; provide a 2x2 (8-byte) buffer instead.
    const data = buildDenseB64(2, 2, () => 1);
    const payload: GridPayload = {
      schema_version: "1",
      encoding: "dense_b64",
      shape: [2, 3],
      dtype: "uint16",
      max: 1,
      total: 4,
      data,
    };
    expect(() => decodeGrid(payload)).toThrow(/length mismatch/);
  });

  it("decodes dense_b64 as little-endian regardless of host order", () => {
    // 0x0102 little-endian → bytes [0x02, 0x01]; must decode to 258.
    const buf = new ArrayBuffer(2);
    new DataView(buf).setUint16(0, 0x0102, true);
    const u8 = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
    const payload: GridPayload = {
      schema_version: "1",
      encoding: "dense_b64",
      shape: [1, 1],
      dtype: "uint16",
      max: 258,
      total: 258,
      data: btoa(bin),
    };
    expect(decodeGrid(payload).cells[0]).toBe(0x0102);
  });

  it("skips out-of-bounds sparse triplets instead of corrupting memory", () => {
    const payload: GridPayload = {
      schema_version: "1",
      encoding: "sparse",
      shape: [2, 2],
      dtype: "uint16",
      max: 9,
      total: 9,
      cells: [
        [0, 0, 4],
        [5, 5, 9], // out of bounds, must be ignored
        [-1, 0, 7], // out of bounds, must be ignored
      ],
    };
    const decoded = decodeGrid(payload);
    expect(Array.from(decoded.cells)).toEqual([4, 0, 0, 0]);
  });
});

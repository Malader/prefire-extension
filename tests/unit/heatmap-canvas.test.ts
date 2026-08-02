import { describe, expect, it, vi } from "vitest";
import { renderHeatmap } from "../../src/render/heatmap-canvas";
import type { DecodedGrid } from "../../src/render/grid-decoder";

interface MockCtx {
  fillStyle: string;
  globalAlpha: number;
  fillRect: ReturnType<typeof vi.fn>;
}

function makeCtx(): MockCtx {
  return {
    fillStyle: "",
    globalAlpha: 1,
    fillRect: vi.fn(),
  };
}

describe("renderHeatmap", () => {
  it("does not throw on an empty grid (all zeros)", () => {
    const ctx = makeCtx();
    const grid: DecodedGrid = {
      shape: [4, 4],
      cells: new Uint16Array(16),
      max: 0,
    };
    expect(() =>
      renderHeatmap(ctx as unknown as CanvasRenderingContext2D, grid, {
        width: 100,
        height: 100,
      }),
    ).not.toThrow();
    expect(ctx.fillRect).not.toHaveBeenCalled();
  });

  it("calls fillRect once per nonzero cell", () => {
    const ctx = makeCtx();
    const cells = new Uint16Array(16);
    cells[0] = 3;
    cells[5] = 7;
    cells[15] = 5;
    const grid: DecodedGrid = { shape: [4, 4], cells, max: 7 };
    renderHeatmap(ctx as unknown as CanvasRenderingContext2D, grid, {
      width: 100,
      height: 100,
      colorRamp: "ct",
    });
    expect(ctx.fillRect).toHaveBeenCalledTimes(3);
    // Final globalAlpha is reset to 1.
    expect(ctx.globalAlpha).toBe(1);
  });

  it("scales cell rects to match grid shape and canvas size", () => {
    const ctx = makeCtx();
    const cells = new Uint16Array(4);
    cells[0] = 1;
    const grid: DecodedGrid = { shape: [2, 2], cells, max: 1 };
    renderHeatmap(ctx as unknown as CanvasRenderingContext2D, grid, {
      width: 100,
      height: 50,
    });
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 50, 25);
  });
});

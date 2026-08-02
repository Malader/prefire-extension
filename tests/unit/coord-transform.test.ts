import { describe, expect, it } from "vitest";
import {
  pixelToWorld,
  worldToPixel,
  type RadarTransform,
} from "../../src/render/coord-transform";

// Mirage radar transform, matching the backend's map configuration.
// origin_x = -3230, origin_y = 1713, scale = 5.0, 1024x1024 image.
const MIRAGE: RadarTransform = {
  origin_x: -3230,
  origin_y: 1713,
  scale: 5.0,
  width: 1024,
  height: 1024,
};

describe("worldToPixel", () => {
  it("maps the origin to (0, 0)", () => {
    const px = worldToPixel({ x: -3230, y: 1713 }, MIRAGE);
    expect(px.x).toBeCloseTo(0, 6);
    expect(px.y).toBeCloseTo(0, 6);
  });

  it("steps right along world-x as positive pixel-x", () => {
    const px = worldToPixel({ x: -3230 + 5 * 512, y: 1713 - 5 * 512 }, MIRAGE);
    expect(px.x).toBeCloseTo(512, 6);
    expect(px.y).toBeCloseTo(512, 6);
  });

  it("inverts world-y so larger world-y is smaller pixel-y", () => {
    const px = worldToPixel({ x: -3230, y: 1713 + 100 }, MIRAGE);
    expect(px.x).toBeCloseTo(0, 6);
    expect(px.y).toBeCloseTo(-20, 6);
  });
});

describe("pixelToWorld", () => {
  it("round-trips through worldToPixel", () => {
    const world = { x: 250, y: -100 };
    const px = worldToPixel(world, MIRAGE);
    const back = pixelToWorld(px, MIRAGE);
    expect(back.x).toBeCloseTo(world.x, 6);
    expect(back.y).toBeCloseTo(world.y, 6);
  });
});

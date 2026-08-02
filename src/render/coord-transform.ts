// World-to-pixel transform for radar overlays. Mirrors the formula the backend
// uses when it places geometry on a radar image, so heatmaps drawn here line up
// with the coordinates the server reports:
//   x = (world.x - radar.origin_x) / radar.scale
//   y = (radar.origin_y - world.y) / radar.scale

export interface RadarTransform {
  origin_x: number;
  origin_y: number;
  scale: number;
  width: number;
  height: number;
}

export interface WorldPoint {
  x: number;
  y: number;
}

export interface PixelPoint {
  x: number;
  y: number;
}

export function worldToPixel(world: WorldPoint, t: RadarTransform): PixelPoint {
  return {
    x: (world.x - t.origin_x) / t.scale,
    y: (t.origin_y - world.y) / t.scale,
  };
}

export function pixelToWorld(pixel: PixelPoint, t: RadarTransform): WorldPoint {
  return {
    x: t.origin_x + pixel.x * t.scale,
    y: t.origin_y - pixel.y * t.scale,
  };
}

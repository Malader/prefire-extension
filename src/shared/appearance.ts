export const APPEARANCE_KEY = "prefire.appearance.v1";
export const PHOTO_KEY = "prefire.wallpaper.v1";
export const WALLPAPERS = ["summit", "city", "forest", "sunset"] as const;

export type Wallpaper = (typeof WALLPAPERS)[number] | "none" | "photo";

export interface Appearance {
  accent: string | null;
  wallpaper: Wallpaper;
  dimming: number;
}
export const DEFAULT_APPEARANCE: Appearance = { accent: null, wallpaper: "none", dimming: 40 };
export const FACEIT_ORANGE = "#ff4b00";

export function readAppearance(value: unknown): Appearance {
  const { accent, wallpaper, dimming } = (value ?? {}) as Partial<Appearance>;
  return {
    accent: typeof accent === "string" && /^#[0-9a-f]{6}$/i.test(accent) ? accent.toLowerCase() : null,
    wallpaper: wallpaper === "photo" ? wallpaper : (WALLPAPERS.find((w) => w === wallpaper) ?? "none"),
    dimming:
      typeof dimming === "number" && Number.isFinite(dimming)
        ? Math.min(90, Math.max(0, Math.round(dimming)))
        : DEFAULT_APPEARANCE.dimming,
  };
}

export function readPhoto(value: unknown): string | null {
  return typeof value === "string" &&
    value.length < 2800000 &&
    /^data:image\/webp;base64,[a-zA-Z0-9+/]+={0,2}$/.test(value)
    ? value
    : null;
}

export function wallpaperUrl(wallpaper: Wallpaper, photo: string | null): string | null {
  if (wallpaper === "none") return null;
  if (wallpaper === "photo") return photo;
  return chrome.runtime.getURL(`wallpapers/${wallpaper}.svg`);
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const s = parseInt(hex.slice(i, i + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function applyAccent(root: HTMLElement, accent: string | null): void {
  if (!accent) {
    root.removeAttribute("data-pf-accent");
    for (const suffix of ["", "-hover", "-pressed", "-ink", "-text"]) {
      root.style.removeProperty("--pf-accent" + suffix);
    }
    return;
  }
  root.style.setProperty("--pf-accent", accent);
  root.style.setProperty("--pf-accent-hover", "color-mix(in srgb, var(--pf-accent), white 14%)");
  root.style.setProperty("--pf-accent-pressed", "color-mix(in srgb, var(--pf-accent), black 16%)");

  const brightness = luminance(accent);
  root.style.setProperty("--pf-accent-ink", brightness > 0.179 ? "#000" : "#fff");

  const white = brightness < 0.28 ? Math.ceil((100 * (0.28 - brightness)) / (1 - brightness)) : 0;
  root.style.setProperty(
    "--pf-accent-text",
    !white ? accent : `color-mix(in srgb-linear, var(--pf-accent), white ${white}%)`,
  );
  root.setAttribute("data-pf-accent", "");
}

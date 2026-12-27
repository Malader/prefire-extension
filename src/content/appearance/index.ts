import {
  APPEARANCE_KEY,
  PHOTO_KEY,
  DEFAULT_APPEARANCE,
  applyAccent,
  readAppearance,
  readPhoto,
  wallpaperUrl,
} from "../../shared/appearance";
import theme from "./theme.css?inline";
import { watchNativeStyles } from "./native-styles";

export function mountAppearance(): () => void {
  const root = document.documentElement;
  const style = document.createElement("style");
  style.textContent = theme;

  let state = DEFAULT_APPEARANCE;
  let host: HTMLElement | null = null;
  let image: HTMLImageElement | null = null;
  let photo: string | null = null;
  let displayed: string | null = null;
  let version = 0;
  let stopNative: (() => void) | undefined;
  const render = (): void => {
    const src = wallpaperUrl(state.wallpaper, photo);
    if (state.accent || src) {
      if (!style.isConnected) (document.head ?? root).append(style);
    } else {
      style.remove();
    }
    if (!src) {
      root.removeAttribute("data-pf-wallpaper");
      host?.remove();
      image = host = null;
      displayed = null;
      return;
    }
    if (!image) {
      host = document.createElement("div");
      host.id = "prefire-wallpaper";
      host.setAttribute("aria-hidden", "true");
      host.style.cssText =
        "all:initial;position:fixed;inset:0;pointer-events:none;z-index:-1;background:#08090d";
      image = new Image();
      image.alt = "";
      image.style.cssText = "display:block;width:100%;height:100%;object-fit:cover";
      host.attachShadow({ mode: "closed" }).append(image);
      root.append(host);
    }
    if (displayed !== src) {
      const target = image;
      image.onerror = () => {
        if (displayed !== src || image !== target) return;
        host?.remove();
        root.removeAttribute("data-pf-wallpaper");
        displayed = null;
        image = host = null;
      };
      image.src = src;
      displayed = src;
    }
    image.style.opacity = String(1 - state.dimming / 100);
    root.setAttribute("data-pf-wallpaper", "");
  };

  const update = async (value: unknown, change?: chrome.storage.StorageChange): Promise<void> => {
    const current = ++version;
    const previous = state;
    state = readAppearance(value);
    if (state.accent !== previous.accent) {
      applyAccent(root, state.accent);
      if (state.accent) stopNative ??= watchNativeStyles();
      else {
        stopNative?.();
        stopNative = undefined;
      }
    }
    if (state.wallpaper !== "photo") photo = null;
    else if (change) photo = readPhoto(change.newValue);
    else if (!photo) {
      render();
      try {
        const saved = await chrome.storage.local.get(PHOTO_KEY);
        if (current !== version) return;
        photo = readPhoto(saved[PHOTO_KEY]);
      } catch {
        return;
      }
    }
    render();
  };

  const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
    if (area !== "local") return;
    if (changes[APPEARANCE_KEY]) {
      void update(changes[APPEARANCE_KEY].newValue, changes[PHOTO_KEY]);
    } else if (changes[PHOTO_KEY] && state.wallpaper === "photo") {
      void update(state, changes[PHOTO_KEY]);
    }
  };
  chrome.storage.onChanged.addListener(onChange);
  void chrome.storage.local
    .get(APPEARANCE_KEY)
    .then((saved) => {
      if (version === 0) void update(saved[APPEARANCE_KEY]);
    })
    .catch(() => {});
  return () => {
    version++;
    displayed = null;
    if (image) image.onerror = null;
    stopNative?.();
    if (state.accent) applyAccent(root, null);
    root.removeAttribute("data-pf-wallpaper");
    host?.remove();
    style.remove();
    if (chrome.runtime?.id) chrome.storage.onChanged.removeListener(onChange);
  };
}

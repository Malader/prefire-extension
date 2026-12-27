import {
  APPEARANCE_KEY,
  PHOTO_KEY,
  DEFAULT_APPEARANCE,
  FACEIT_ORANGE,
  applyAccent,
  readAppearance,
  readPhoto,
  wallpaperUrl,
  type Appearance,
  type Wallpaper,
} from "../shared/appearance";
import { t } from "../shared/i18n";

const COLORS = [
  FACEIT_ORANGE,
  "#ff354b",
  "#ff52a5",
  "#ac74ff",
  "#507dff",
  "#34beff",
  "#24d6b1",
  "#98da4b",
  "#ffc443",
];

function checkSize(width: number, height: number): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 32768 ||
    height > 32768 ||
    width * height > 64_000_000
  )
    throw new Error("Invalid dimensions");
}

async function checkHeader(file: File): Promise<void> {
  // JPEG dimensions can follow variable-length metadata. PNG and WebP store them near the start.
  const header = file.type === "image/jpeg" ? file : file.slice(0, 30);
  const data = new DataView(await header.arrayBuffer());
  const size = data.byteLength;
  if (
    file.type === "image/png" &&
    size >= 24 &&
    data.getUint32(0) === 0x89504e47 &&
    data.getUint32(4) === 0x0d0a1a0a &&
    data.getUint32(12) === 0x49484452
  ) {
    return checkSize(data.getUint32(16), data.getUint32(20));
  }
  if (
    file.type === "image/webp" &&
    size >= 30 &&
    data.getUint32(0) === 0x52494646 &&
    data.getUint32(8) === 0x57454250
  ) {
    switch (data.getUint32(12)) {
      case 0x56503820:
        return checkSize(data.getUint16(26, true) & 0x3fff, data.getUint16(28, true) & 0x3fff);
      case 0x5650384c: {
        const bits = data.getUint32(21, true);
        return checkSize(1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff));
      }
      case 0x56503858:
        return checkSize(
          1 + (data.getUint32(24, true) & 0xffffff),
          1 + (data.getUint32(26, true) >>> 8),
        );
    }
  }
  if (file.type === "image/jpeg" && size >= 2 && data.getUint16(0) === 0xffd8) {
    let offset = 2;
    while (offset + 4 <= size && data.getUint8(offset) === 0xff) {
      const marker = data.getUint8(offset + 1);
      if (marker === 0xff) {
        offset++;
        continue;
      }
      const length = data.getUint16(offset + 2);
      if (length < 2 || offset + 2 + length > size || marker === 0xda || marker === 0xd9) break;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8) {
        return checkSize(data.getUint16(offset + 7), data.getUint16(offset + 5));
      }
      offset += 2 + length;
    }
  }
  throw new Error("Invalid image header");
}

export async function preparePhoto(file: File): Promise<string> {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 10 * 1024 * 1024 ||
    !Number.isSafeInteger(file.size) ||
    file.size < 1
  )
    throw new Error("Invalid image");
  // A small compressed file can still require a large bitmap. Check dimensions before decoding.
  await checkHeader(file);

  const bitmap = await createImageBitmap(file);
  try {
    checkSize(bitmap.width, bitmap.height);

    const scale = Math.min(1, 2560 / bitmap.width, 1440 / bitmap.height);
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(bitmap.width * scale)),
      Math.max(1, Math.round(bitmap.height * scale)),
    );
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    let blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.84 });
    if (blob.size > 2_000_000) {
      blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.65 });
    }
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.onabort = reject;
      reader.readAsDataURL(blob);
    });
    if (!readPhoto(data)) throw new Error("Image too large");
    return data;
  } finally {
    bitmap.close();
  }
}

export function setupAppearance(): void {
  const rail = document.querySelector<HTMLButtonElement>('button[data-section="appearance"]')!;
  let changed = false;
  const listen = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
    if (area !== "local" || !changes[APPEARANCE_KEY]) return;
    changed = true;
    applyAccent(document.documentElement, readAppearance(changes[APPEARANCE_KEY].newValue).accent);
  };
  chrome.storage?.onChanged?.addListener(listen);
  void chrome.storage?.local
    ?.get(APPEARANCE_KEY)
    .then((saved) => {
      if (!changed) applyAccent(document.documentElement, readAppearance(saved[APPEARANCE_KEY]).accent);
    })
    .catch(() => {});
  rail.addEventListener(
    "click",
    () => {
      changed = true;
      chrome.storage.onChanged?.removeListener?.(listen);
      initAppearance();
    },
    { once: true },
  );
}

function initAppearance(): void {
  const section = document.querySelector<HTMLElement>(".appearance")!;
  const color = section.querySelector<HTMLInputElement>("#theme-color")!;
  const dimming = section.querySelector<HTMLInputElement>("#theme-dimming")!;
  const scene = section.querySelector<HTMLElement>(".theme-scene")!;
  const palette = section.querySelector<HTMLElement>("#accent-list")!;
  const backgrounds = section.querySelectorAll<HTMLButtonElement>("[data-wallpaper]");
  const upload = section.querySelector<HTMLButtonElement>("#photo-upload")!;
  const file = section.querySelector<HTMLInputElement>("#theme-file")!;
  const remove = section.querySelector<HTMLButtonElement>("#photo-remove")!;
  const error = section.querySelector<HTMLElement>("#appearance-error")!;
  let saved: Appearance | undefined;
  let edits: Partial<Appearance> = {};
  const pending = new Set<Partial<Appearance>>();
  let photo: string | null | undefined;
  let preview: string | null = null;
  const photoButton = section.querySelector<HTMLButtonElement>('[data-wallpaper="photo"]')!;
  let timer: number | undefined;
  let uploadVersion = 0;
  const swatches = COLORS.map((hex) => {
    const button = document.createElement("button");
    button.style.backgroundColor = hex;
    button.title = button.ariaLabel = hex === FACEIT_ORANGE ? "FACEIT" : hex.toUpperCase();
    button.addEventListener("click", () => change({ accent: hex === FACEIT_ORANGE ? null : hex }));
    palette.append(button);
    return button;
  });

  function current(): Appearance {
    return Object.assign({}, saved ?? DEFAULT_APPEARANCE, ...pending, edits);
  }

  function render(): void {
    const state = current();
    applyAccent(document.documentElement, state.accent);
    color.value = state.accent ?? FACEIT_ORANGE;
    section.querySelector("output[for=theme-color]")!.textContent = color.value.toUpperCase();
    swatches.forEach((swatch, i) =>
      swatch.setAttribute("aria-pressed", String(color.value === COLORS[i])),
    );
    for (const button of backgrounds) {
      const name = button.dataset.wallpaper as Wallpaper;
      button.hidden = name === "photo" && !photo;
      button.setAttribute("aria-pressed", String(name === state.wallpaper));
    }
    const url = wallpaperUrl(state.wallpaper, photo ?? null);
    if (url !== preview) {
      scene.style.backgroundImage = url ? `url("${url}")` : "none";
      preview = url;
    }
    scene.style.opacity = String(1 - state.dimming / 100);
    dimming.closest("label")!.hidden = !url;
    dimming.value = String(state.dimming);
    section.querySelector("output[for=theme-dimming]")!.textContent = state.dimming + "%";
    remove.hidden = !photo;
  }

  function showPhoto(data: string | null): void {
    if (photo === data) return;
    photo = data;
    photoButton.style.setProperty("--scene", data ? `url("${data}")` : "none");
  }

  function showError(reason: "invalid" | "failed"): void {
    error.dataset.i18n = `options.appearance.${reason}`;
    error.textContent = t(`options.appearance.${reason}`);
    error.hidden = false;
  }

  async function load(): Promise<void> {
    try {
      const stored = await chrome.storage.local.get([APPEARANCE_KEY, PHOTO_KEY]);
      saved ??= readAppearance(stored[APPEARANCE_KEY]);
      if (photo === undefined) showPhoto(readPhoto(stored[PHOTO_KEY]));
      render();
    } catch {
      showError("failed");
    }
  }

  async function save(image?: string | null): Promise<void> {
    timer = undefined;

    const patch = edits;
    edits = {};
    pending.add(patch);

    const write = async (base: Appearance): Promise<void> => {
      const next = { ...base, ...patch };
      if (next.wallpaper === "photo" && (image === null || (image === undefined && photo === null))) {
        next.wallpaper = "none";
      }
      const values: Record<string, unknown> = { [APPEARANCE_KEY]: next };
      if (image !== undefined) values[PHOTO_KEY] = image;
      await chrome.storage.local.set(values);
      saved = next;
      if (image !== undefined) showPhoto(image);
    };
    try {
      if (navigator.locks?.request) {
        // The popup and drawer can edit different fields at once. Merge against the latest saved values.
        await navigator.locks.request(APPEARANCE_KEY, async () => {
          const stored = await chrome.storage.local.get(APPEARANCE_KEY);
          await write(readAppearance(stored[APPEARANCE_KEY]));
        });
      } else {
        await write(current());
      }
    } catch {
      showError("failed");
    } finally {
      pending.delete(patch);
      render();
    }
  }

  function change(patch: Partial<Appearance>, live = false, image?: string | null): void {
    if (patch.wallpaper || image === null) uploadVersion++;
    Object.assign(edits, patch);
    error.hidden = true;
    render();
    if (live) {
      timer ??= window.setTimeout(() => void save(), 45);
    } else {
      window.clearTimeout(timer);
      void save(image);
    }
  }

  for (const button of backgrounds) {
    const wallpaper = button.dataset.wallpaper as Wallpaper;
    const url = wallpaperUrl(wallpaper, null);
    button.style.setProperty("--scene", url ? `url("${url}")` : "none");
    button.addEventListener("click", () => change({ wallpaper }));
  }
  for (const event of ["input", "change"]) {
    color.addEventListener(event, () => change({ accent: color.value }, event === "input"));
    dimming.addEventListener(event, () => change({ dimming: Number(dimming.value) }, event === "input"));
  }
  section
    .querySelector("#appearance-reset")!
    .addEventListener("click", () => change(DEFAULT_APPEARANCE));
  upload.addEventListener("click", () => file.click());
  file.addEventListener("change", async () => {
    const chosen = file.files?.[0];
    file.value = "";
    if (!chosen) return;
    const version = ++uploadVersion;
    upload.disabled = true;
    try {
      const data = await preparePhoto(chosen);
      // Choosing another background while the file is decoding supersedes this upload.
      if (version === uploadVersion) change({ wallpaper: "photo" }, false, data);
    } catch {
      if (version === uploadVersion) showError("invalid");
    } finally {
      upload.disabled = false;
    }
  });
  remove.addEventListener("click", () => {
    change({}, false, null);
  });
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area !== "local" || !(changes[APPEARANCE_KEY] || changes[PHOTO_KEY])) return;
    const previous = current().wallpaper;
    if (changes[APPEARANCE_KEY]) saved = readAppearance(changes[APPEARANCE_KEY].newValue);
    if (changes[PHOTO_KEY] || previous !== current().wallpaper) uploadVersion++;
    if (changes[PHOTO_KEY]) showPhoto(readPhoto(changes[PHOTO_KEY].newValue));
    render();
  });
  void load();
}

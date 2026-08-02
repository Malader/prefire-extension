import overlayCss from "./overlay.css?inline";
import { AGG_METER_CSS } from "../../render/agg-meter";
import { LEVEL_RING_CSS } from "../../render/level-ring";
import { escapeText } from "../../shared/sanitize";
import { CONTEXT_INVALIDATED_ERROR, sendMessage } from "../../shared/messaging";
import { t } from "../../shared/i18n";
import { OVERLAY_HOST_ID as HOST_ID } from "./injected-attrs";
import {
  PREFIRE_BRAND_CSS,
  prefireBetaBadgeHtml,
  prefireMarkSvg,
  prefireWordmarkHtml,
} from "./brand";

export interface OverlayShell {
  host: HTMLElement;
  shadow: ShadowRoot;
  body: HTMLElement;
  setStatus(state: "ok" | "warn" | "err" | "neutral", text: string): void;
  setTitle(text: string): void;
  destroy(): void;
}

export interface OverlayShellConfig {
  /**
   * Called when the user clicks the close (×) button. When provided, the shell
   * does NOT auto-destroy, the caller decides (e.g. collapse back to a chip).
   * When omitted, the close button destroys the shell.
   */
  onClose?: () => void;
  /** Optional brand name override (defaults to "Prefire"). */
  title?: string;
}

/**
 * Mount a Shadow DOM container fixed to the page. Idempotent: removes any
 * pre-existing shell with the same id before creating a fresh one.
 */
export function mountOverlayShell(config: OverlayShellConfig = {}): OverlayShell {
  const existing = document.getElementById(HOST_ID);
  if (existing) existing.remove();

  const host = document.createElement("div");
  host.id = HOST_ID;
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = overlayCss + AGG_METER_CSS + LEVEL_RING_CSS + PREFIRE_BRAND_CSS;
  shadow.appendChild(style);

  const shell = document.createElement("div");
  shell.className = "shell";
  shadow.appendChild(shell);

  // Header
  const head = document.createElement("div");
  head.className = "head";
  shell.appendChild(head);

  // Brand lockup: the Prefire mark + PREFIRE wordmark (see shared/brand.ts).
  // A title like "Prefire scout" renders its remainder ("scout") as a muted
  // suffix after the wordmark, so the brand always reads as the lockup.
  const brand = document.createElement("div");
  brand.className = "brand";
  brand.innerHTML = `${prefireMarkSvg("overlay", 20)}${prefireWordmarkHtml()}${prefireBetaBadgeHtml()}<div class="brand-suffix"></div>`;
  const brandSuffix = brand.querySelector<HTMLDivElement>(".brand-suffix")!;
  const applyTitle = (text: string): void => {
    const m = text.match(/^\s*prefire\s*[—–\-·:]?\s*(.*)$/i);
    brandSuffix.textContent = m ? m[1] : text;
  };
  applyTitle(config.title ?? "Prefire");
  head.appendChild(brand);

  const statusPill = document.createElement("span");
  statusPill.className = "status-pill";
  statusPill.innerHTML = `<span class="dot"></span>${escapeText(t("status.idle"))}`;
  head.appendChild(statusPill);

  const spacer = document.createElement("div");
  spacer.className = "head-spacer";
  head.appendChild(spacer);

  // ─── Dock-side toggle: moves the panel to the left or right edge ───
  const dockBtn = makeIconBtn(
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 17l-5-5 5-5"/><path d="M18 17l-5-5 5-5"/></svg>`,
    t("shell.dockToLeft"),
  );
  dockBtn.classList.add("dock-btn");
  head.appendChild(dockBtn);

  const DOCK_KEY = "prefire.dockSide";
  let dockSide: "left" | "right" = "right";
  try {
    if (localStorage.getItem(DOCK_KEY) === "left") dockSide = "left";
  } catch {
    /* storage may be unavailable on some pages */
  }

  const applyDock = (): void => {
    // The offset is measured from the right edge; transform stays on the
    // compositor and does not trigger layout.
    const vw = document.documentElement.clientWidth;
    const shift = Math.max(0, vw - shell.offsetWidth - 28);
    shell.style.setProperty("--dock-shift", `-${shift}px`);
    shell.classList.toggle("dock-left", dockSide === "left");
    dockBtn.classList.toggle("flipped", dockSide === "left");
    const label = dockSide === "left" ? t("shell.dockToRight") : t("shell.dockToLeft");
    dockBtn.setAttribute("aria-label", label);
    dockBtn.title = label;
  };

  dockBtn.addEventListener("click", () => {
    dockSide = dockSide === "left" ? "right" : "left";
    try {
      localStorage.setItem(DOCK_KEY, dockSide);
    } catch {
      /* ignore */
    }
    applyDock();
  });

  // Keep the panel at the left edge when the window resizes (rAF-throttled).
  let resizeQueued = false;
  const onResize = (): void => {
    if (!host.isConnected) {
      window.removeEventListener("resize", onResize);
      return;
    }
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => {
      resizeQueued = false;
      if (dockSide === "left") applyDock();
    });
  };
  window.addEventListener("resize", onResize);

  // Settings button (opens options page)
  const settingsBtn = makeIconBtn(
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9 1.65 1.65 0 0 0 4.27 7.18l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09A1.65 1.65 0 0 0 15 4.6a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
    t("common.settings"),
  );
  settingsBtn.addEventListener("click", () => {
    // Background opens the options page via chrome.runtime.openOptionsPage();
    // only if that round-trip fails do we fall back to opening the page URL.
    // The hardened sendMessage never rejects; a dead context (extension
    // reloaded under this tab) is a quiet no-op, the invalidation teardown is
    // already removing this panel.
    void sendMessage({ kind: "open_options" }).then((res) => {
      if (!res || res.ok || res.error === CONTEXT_INVALIDATED_ERROR) return;
      try {
        const url = chrome.runtime.getURL("src/options/options.html");
        window.open(url, "_blank");
      } catch {
        /* orphaned mid-click, nothing to open */
      }
    });
  });
  head.appendChild(settingsBtn);

  // Close button
  const closeBtn = makeIconBtn(
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>`,
    t("common.close"),
  );
  head.appendChild(closeBtn);

  const body = document.createElement("div");
  body.className = "body";
  shell.appendChild(body);

  // Apply the saved side without animating the move, then enable transitions on
  // the next frame along with the fade-in.
  shell.classList.add("no-anim");
  applyDock();
  requestAnimationFrame(() => shell.classList.remove("no-anim"));

  const destroy = () => {
    window.removeEventListener("resize", onResize);
    host.remove();
  };
  closeBtn.addEventListener("click", () => {
    if (config.onClose) {
      config.onClose();
    } else {
      destroy();
    }
  });

  // Escape closes the panel when focus is inside it.
  shell.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Escape") closeBtn.click();
  });

  const setStatus = (
    state: "ok" | "warn" | "err" | "neutral",
    text: string,
  ): void => {
    statusPill.classList.remove("ok", "warn", "err");
    if (state === "ok") statusPill.classList.add("ok");
    if (state === "warn") statusPill.classList.add("warn");
    if (state === "err") statusPill.classList.add("err");
    statusPill.innerHTML = `<span class="dot"></span>${escapeText(text)}`;
  };

  const setTitle = (text: string): void => {
    applyTitle(text);
  };

  return { host, shadow, body, setStatus, setTitle, destroy };
}

function makeIconBtn(svg: string, label: string): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.className = "icon-btn";
  btn.type = "button";
  btn.setAttribute("aria-label", label);
  btn.title = label;
  btn.innerHTML = svg;
  return btn;
}

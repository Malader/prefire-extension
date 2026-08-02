/**
 * Compact «mini-chip» presentation of the player-profile overlay, the
 * `profileDefaultState: "chip"` mode from options («Default state»).
 *
 * Instead of auto-opening the full sidebar, the profile page gets a small
 * branded pill docked in the same corner the sidebar would occupy. Clicking it
 * expands into the full overlay (the caller wires `onExpand` to the normal
 * mount path and destroys the chip). The chip itself is static, no fetches,
 * no background round-trips, so it stays as cheap as showing nothing.
 */

import { PROFILE_CHIP_HOST_ID } from "../shared/injected-attrs";
import {
  PREFIRE_BRAND_CSS,
  prefireMarkSvg,
  prefireWordmarkHtml,
} from "../shared/brand";
import { t } from "../../shared/i18n";

export interface ProfileChip {
  host: HTMLElement;
  destroy(): void;
}

export interface ProfileChipConfig {
  /** Called when the user clicks the chip to expand it into the full overlay. */
  onExpand: () => void;
}

const CHIP_CSS = `
:host { all: initial; contain: layout style; }
.chip {
  all: unset;
  position: fixed;
  top: 14px;
  right: 14px;
  z-index: 2147483647;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px 7px 9px;
  background: #131313;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 999px;
  box-shadow:
    0 1px 2px rgba(0, 0, 0, 0.3),
    0 8px 24px rgba(0, 0, 0, 0.4);
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  font-size: 12.5px;
  font-weight: 600;
  color: #ebebeb;
  cursor: pointer;
  -webkit-font-smoothing: antialiased;
}
.chip:hover { border-color: rgba(255, 85, 0, 0.4); color: #ffffff; }
.chip:active { transform: scale(0.97); }
.chip:focus-visible { outline: 2px solid #ffa161; outline-offset: 1px; }
.brand {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
}
.brand svg { display: block; }
.nick {
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #a3a3a3;
  font-weight: 500;
}
${PREFIRE_BRAND_CSS}
.pf-word { font-size: 11.5px; }
`;

/**
 * Mount the mini-chip. Idempotent: removes any pre-existing chip host with the
 * same id before creating a fresh one (mirrors mountOverlayShell).
 */
export function mountProfileChip(
  nickname: string,
  config: ProfileChipConfig,
): ProfileChip {
  const existing = document.getElementById(PROFILE_CHIP_HOST_ID);
  if (existing) existing.remove();

  const host = document.createElement("div");
  host.id = PROFILE_CHIP_HOST_ID;
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = CHIP_CSS;
  shadow.appendChild(style);

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "chip";

  // The shared brand lockup (mark plus wordmark) from shared/brand.ts. Static
  // markup, with no user data interpolated into it.
  const brand = document.createElement("span");
  brand.className = "brand";
  brand.innerHTML = `${prefireMarkSvg("profile-chip", 16)}${prefireWordmarkHtml()}`;

  // The nickname comes from the page URL, always textContent, never innerHTML.
  const nick = document.createElement("span");
  nick.className = "nick";
  nick.textContent = nickname;

  const label = t("chip.label", { name: nickname });
  btn.setAttribute("aria-label", label);
  btn.title = label;

  btn.append(brand, nick);
  btn.addEventListener("click", () => config.onExpand());
  shadow.appendChild(btn);

  return { host, destroy: () => host.remove() };
}

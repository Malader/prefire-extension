import { PROFILE_CHIP_HOST_ID } from "../shared/injected-attrs";
import { PREFIRE_BRAND_CSS, prefireMarkSvg, prefireWordmarkHtml } from "../shared/brand";
import { t } from "../../shared/i18n";
import { FONT_SANS } from "../../shared/fonts";

export interface ProfileChip {
  host: HTMLElement;
  destroy(): void;
}

export interface ProfileChipConfig {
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
  gap: 8px;
  box-sizing: border-box;
  max-width: calc(100vw - 28px);
  min-height: 36px;
  padding: 8px 12px;
  background: #1e1e1e;
  border: 1px solid rgba(241, 241, 241, 0.08);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.34);
  font-family: ${FONT_SANS};
  font-size: 13px;
  font-weight: 700;
  color: #f1f1f1;
  cursor: pointer;
  -webkit-font-smoothing: antialiased;
}
.chip:hover { background: #292929; border-color: rgba(241, 241, 241, 0.16); }
.chip:active { background: #383838; }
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
  color: #ccc;
}
${PREFIRE_BRAND_CSS}
.pf-word { font-size: 11.5px; }
`;

export function mountProfileChip(nickname: string, config: ProfileChipConfig): ProfileChip {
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

  const brand = document.createElement("span");
  brand.className = "brand";
  brand.innerHTML = `${prefireMarkSvg("profile-chip", 16)}${prefireWordmarkHtml()}`;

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

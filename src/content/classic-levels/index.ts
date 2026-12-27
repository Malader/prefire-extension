import { gateContentScript } from "../shared/enabled-gate";
import { CLASSIC_LEVEL_ATTR as NUMBER_ATTR } from "../shared/injected-attrs";

export const CLASSIC_LEVELS_STYLE_ID = "prefire-classic-levels";
const ICON = 'svg[class*="SkillIcon__StyledSvg"]';
const CURRENT_ICON = "svg[data-level][data-colour-style]";
const GLYPH = 'g[data-part="glyph"]';
const NUMBER = `text[${NUMBER_ATTR}]`;
const READY_ICON = `${CURRENT_ICON}:has(> ${NUMBER})`;
export const CLASSIC_LEVELS_CSS =
  `${READY_ICON},${ICON}{` +
  "--f-palette-gray-0:#ccc;" +
  "--f-palette-activeGreen-50:#2bff2b;" +
  "--f-palette-amber-50:#ffdc2b;" +
  "--f-palette-orange-50:#ff612b;" +
  "--f-palette-heatedOrange-50:#ff2b2b;" +
  "}" +
  `${ICON} .rebranded-level-number{display:none !important;}` +
  `${ICON} text.level-number{display:initial !important;}` +
  `${ICON} text.level-number:not(.nq){fill:var(--fill-start) !important;}` +
  `${READY_ICON} > ${GLYPH}{display:none !important;}` +
  `${READY_ICON} > ${NUMBER}{font:700 10px Geist,Arial,sans-serif;` +
  "fill:var(--_si-fill-start);pointer-events:none;user-select:none;}";

let observer: MutationObserver | undefined;

function syncLevel(icon: Element): void {
  const number = icon.querySelector(NUMBER);
  const level = icon.getAttribute("data-level");
  if (
    !level ||
    !/^(?:[1-9]|10)$/.test(level) ||
    !icon.hasAttribute("data-colour-style") ||
    icon.getAttribute("data-calibration") === "true" ||
    icon.querySelector(GLYPH)?.getAttribute("data-glyph") !== level
  ) {
    number?.remove();
    return;
  }
  if (number) {
    if (number.textContent !== level) number.textContent = level;
    return;
  }
  const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
  text.setAttribute(NUMBER_ATTR, "");
  text.setAttribute("aria-hidden", "true");
  text.setAttribute("text-anchor", "middle");
  text.setAttribute("x", "12");
  text.setAttribute("y", "15.5");
  text.textContent = level;
  icon.appendChild(text);
}

function updateLevels(records: MutationRecord[]): void {
  const icons = new Set<Element>();
  for (const { target, addedNodes } of records) {
    if (target instanceof SVGElement) {
      const icon = target.closest("svg");
      if (icon) icons.add(icon);
    }
    for (const node of addedNodes) {
      if (!(node instanceof Element)) continue;
      if (node.matches(CURRENT_ICON)) icons.add(node);
      if (node.childElementCount) {
        node.querySelectorAll(CURRENT_ICON).forEach((icon) => icons.add(icon));
      }
    }
  }
  icons.forEach(syncLevel);
}

function injectClassicLevelsStyle(): void {
  if (document.getElementById(CLASSIC_LEVELS_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = CLASSIC_LEVELS_STYLE_ID;
  style.textContent = CLASSIC_LEVELS_CSS;
  (document.head ?? document.documentElement).appendChild(style);
  document.querySelectorAll(CURRENT_ICON).forEach(syncLevel);
  observer = new MutationObserver(updateLevels);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributeFilter: ["data-level", "data-glyph", "data-calibration", "data-colour-style"],
  });
}

function removeClassicLevelsStyle(): void {
  observer?.disconnect();
  observer = undefined;
  document.querySelectorAll(NUMBER).forEach((number) => number.remove());
  document.getElementById(CLASSIC_LEVELS_STYLE_ID)?.remove();
}

gateContentScript(
  { start: injectClassicLevelsStyle, stop: removeClassicLevelsStyle },
  { featureKey: "classicLevelsEnabled" },
);

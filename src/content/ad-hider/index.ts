import { gateContentScript } from "../shared/enabled-gate";

export const AD_HIDER_STYLE_ID = "prefire-ad-hider";
export const AD_HIDER_CSS =
  '[class*="AdPlaceholder"],[class*="AdPlacement"],[class*="AdContainer"]{display:none !important;}';

function injectAdHiderStyle(): void {
  if (document.getElementById(AD_HIDER_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = AD_HIDER_STYLE_ID;
  style.textContent = AD_HIDER_CSS;
  (document.head ?? document.documentElement).appendChild(style);
}

function removeAdHiderStyle(): void {
  document.getElementById(AD_HIDER_STYLE_ID)?.remove();
}

gateContentScript(
  { start: injectAdHiderStyle, stop: removeAdHiderStyle },
  { featureKey: "hideAdsEnabled" },
);

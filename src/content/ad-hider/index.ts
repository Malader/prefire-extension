/**
 * Site-wide ad-hider content script. Runs on every faceit.com page and hides
 * FACEIT's own "Go premium" upsell banners and ad slots.
 *
 * Approach: inject a single `<style>` block that `display:none`s FACEIT's ad
 * styled-component family (class names contain `AdPlaceholder` / `AdPlacement`
 * / `AdContainer`, the visible banner plus its wrappers, so the reserved
 * layout space collapses too). Pure CSS, so it also covers ad slots the SPA
 * renders later, no MutationObserver, no flicker, and the surrounding page
 * reflows cleanly. Runs at document_start so the rule is present before FACEIT
 * ever paints an ad.
 *
 * Feature switch: "Hide FACEIT ads" (hideAdsEnabled, on by default). Rides the
 * shared enabled-gate exactly like the profile and room toggles: the style is
 * injected only while BOTH the master switch AND hideAdsEnabled are on, and it
 * is added or removed live when either flips, with no page reload.
 */

import { gateContentScript } from "../shared/enabled-gate";

/** Id of the injected <style>, `prefire` prefix per the naming convention. */
export const AD_HIDER_STYLE_ID = "prefire-ad-hider";

/**
 * Selectors for FACEIT's ad styled-component family. The trailing styled-
 * components hash is not stable across builds, so match the stable semantic
 * prefix as a substring. Observed on both /matchmaking and /cs2/room/*:
 * AdPlaceholderHolder/Content, (Overview__)AdPlacementWrapper,
 * AdContainerOuter/AdContainer. `!important` beats FACEIT's own layout rules.
 */
export const AD_HIDER_CSS =
  '[class*="AdPlaceholder"],[class*="AdPlacement"],[class*="AdContainer"]{display:none !important;}';

function injectAdHiderStyle(): void {
  if (document.getElementById(AD_HIDER_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = AD_HIDER_STYLE_ID;
  style.textContent = AD_HIDER_CSS;
  // At document_start <head> may not be parsed yet; documentElement always
  // exists and a <style> applies wherever it sits in the document.
  (document.head ?? document.documentElement).appendChild(style);
}

function removeAdHiderStyle(): void {
  document.getElementById(AD_HIDER_STYLE_ID)?.remove();
}

gateContentScript(
  { start: injectAdHiderStyle, stop: removeAdHiderStyle },
  { featureKey: "hideAdsEnabled" },
);

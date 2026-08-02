// Prefire brand lockup for injected UI (overlay/panel headers, rail button).
//
// The mark is brand/prefire-mark.svg inlined (clip id namespaced per call site
// so several copies can coexist in one tree). The wordmark follows the brand
// spec from brand/README.md, Archivo Black (heavy system fallback), oblique
// skewX(-16deg), PRE in orange / FIRE in white. Content scripts must not pull
// Google Fonts into faceit.com pages, so the wordmark is CSS text, not the
// webfont-dependent lockup SVG.

export const BRAND_ORANGE = "#FF5A1F";
export const BRAND_WHITE = "#F2F2F5";

/** The Prefire lock-on radar mark. `idSuffix` namespaces the SVG clip id. */
export function prefireMarkSvg(idSuffix: string, size = 20): string {
  const clip = `pf-clip-${idSuffix}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="${size}" height="${size}" aria-hidden="true"><defs><clipPath id="${clip}"><circle cx="64" cy="64" r="46"/></clipPath></defs><circle cx="64" cy="64" r="46" fill="#0D0D11"/><g clip-path="url(#${clip})"><circle cx="64" cy="64" r="34" fill="none" stroke="#FF5A1F" stroke-width="0.5" opacity="0.3"/><circle cx="64" cy="64" r="22" fill="none" stroke="#FF5A1F" stroke-width="0.5" opacity="0.3"/><circle cx="64" cy="64" r="11" fill="none" stroke="#FF5A1F" stroke-width="0.5" opacity="0.3"/><g stroke="#FF5A1F" stroke-width="0.5" opacity="0.16"><line x1="64" y1="20" x2="64" y2="108"/><line x1="20" y1="64" x2="108" y2="64"/></g><circle cx="64" cy="64" r="44" fill="none" stroke="#FF5A1F" stroke-width="3" stroke-dasharray="0.8 4.2" opacity="0.5"/><path d="M64 64 L64 18 A46 46 0 0 1 96.5 31.5 Z" fill="#FF5A1F" opacity="0.16"/><line x1="64" y1="64" x2="96.5" y2="31.5" stroke="#FF5A1F" stroke-width="1.6"/><circle cx="92" cy="46" r="5" fill="#FF5A1F" opacity="0.28"/><circle cx="92" cy="46" r="2.4" fill="#FF5A1F"/><circle cx="40" cy="50" r="4" fill="#FF5A1F" opacity="0.20"/><circle cx="40" cy="50" r="2" fill="#FF5A1F"/><circle cx="66" cy="39" r="3" fill="#FF5A1F" opacity="0.16"/><circle cx="66" cy="39" r="1.8" fill="#FF5A1F"/><circle cx="54" cy="84" r="1.8" fill="#FF5A1F"/></g><g fill="none" stroke="#FF5A1F" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 30 L8 8 L30 8"/><path d="M98 8 L120 8 L120 30"/><path d="M120 98 L120 120 L98 120"/><path d="M30 120 L8 120 L8 98"/></g><g fill="none" stroke="#FF5A1F" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"><path d="M14 28 L14 14 L28 14"/><path d="M100 14 L114 14 L114 28"/><path d="M114 100 L114 114 L100 114"/><path d="M28 114 L14 114 L14 100"/></g><g fill="#FF5A1F"><polygon points="9,9 17,9 9,17"/><polygon points="119,9 111,9 119,17"/><polygon points="119,119 111,119 119,111"/><polygon points="9,119 17,119 9,111"/></g><g stroke="#FF5A1F" stroke-width="2.5"><line x1="64" y1="4" x2="64" y2="12"/><line x1="64" y1="116" x2="64" y2="124"/><line x1="4" y1="64" x2="12" y2="64"/><line x1="116" y1="64" x2="124" y2="64"/></g><circle cx="64" cy="64" r="4" fill="none" stroke="#FF5A1F" stroke-width="0.8" opacity="0.5"/><circle cx="64" cy="64" r="2" fill="#FF5A1F"/></svg>`;
}

/** PREFIRE wordmark (PRE orange / FIRE white). Style via PREFIRE_BRAND_CSS. */
export function prefireWordmarkHtml(): string {
  return `<span class="pf-word"><span class="pf-pre">PRE</span><span class="pf-fire">FIRE</span></span>`;
}

export function prefireBetaBadgeHtml(): string {
  return `<span class="pf-beta">BETA</span>`;
}

/** Shared styles for the wordmark + beta badge. Append to the host's CSS. */
export const PREFIRE_BRAND_CSS = `
.pf-word { font-family:'Archivo Black','Arial Black',Arial,sans-serif; font-weight:900;
  font-size:13px; line-height:1; letter-spacing:-.01em; transform:skewX(-16deg);
  display:inline-block; user-select:none; white-space:nowrap; }
.pf-word .pf-pre { color:${BRAND_ORANGE}; }
.pf-word .pf-fire { color:${BRAND_WHITE}; }
.pf-beta { font-size:8px; font-weight:800; letter-spacing:.09em; color:${BRAND_ORANGE};
  border:1px solid rgba(255,90,31,.45); border-radius:4px; padding:2px 4px 1px;
  line-height:1; display:inline-block; user-select:none; }
`;

import { t, type MessageKey } from "../shared/i18n";
import { FONT_MONO } from "../shared/fonts";

export type AggVariant = "bar" | "arc" | "dot";

export type AggSize = "xs" | "s" | "m";

export type AggBand = "none" | "calm" | "mid" | "hot";
export const AGG_VARIANT: AggVariant = "bar";

export function aggBand(agg: number | null): AggBand {
  if (agg === null || !Number.isFinite(agg)) return "none";
  if (agg >= 0.5) return "hot";
  if (agg >= 0.35) return "mid";
  return "calm";
}

const AGG_WORD_KEY: Record<AggBand, MessageKey> = {
  none: "agg.word.none",
  calm: "agg.word.calm",
  mid: "agg.word.mid",
  hot: "agg.word.hot",
};

export function aggWord(band: AggBand): string {
  return t(AGG_WORD_KEY[band]);
}

function aggAria(agg: number | null): string {
  const pct = agg === null ? null : Math.round(agg * 100);
  return pct === null ? t("agg.ariaNoData") : t("agg.ariaValue", { pct, word: aggWord(aggBand(agg)) });
}

export interface AggMeterOpts {
  variant?: AggVariant;
  size?: AggSize;
  showWord?: boolean;
  loading?: boolean;
}

export function aggMeterHtml(agg: number | null, opts: AggMeterOpts = {}): string {
  const a = agg != null && Number.isFinite(agg) ? agg : null;
  const cssVal = a === null ? 0 : Math.min(1, Math.max(0, a));
  const variant = opts.variant ?? AGG_VARIANT;
  const size = opts.size ?? "s";
  const band = aggBand(a);
  const pct = a === null ? null : Math.round(a * 100);
  const val = opts.loading ? "…" : pct === null ? "—" : `${pct}%`;
  const aria = aggAria(a);
  const word = opts.showWord ? `<span class="agg-meter__word">${aggWord(band)}</span>` : "";
  const core =
    variant === "arc"
      ? `<svg viewBox="0 0 20 20" aria-hidden="true"><circle class="agg-meter__ring" pathLength="100" cx="10" cy="10" r="8"/><circle class="agg-meter__arc" pathLength="100" cx="10" cy="10" r="8"/></svg>`
      : variant === "dot"
        ? `<span class="agg-meter__pip"></span>`
        : `<span class="agg-meter__track"><span class="agg-meter__fill"></span></span>`;
  return (
    `<span class="agg-meter agg-meter--${variant} agg-meter--${size}"` +
    ` data-band="${band}"${opts.loading ? ` data-loading="1"` : ""}` +
    ` style="--agg:${cssVal}" role="img" aria-label="${aria}" title="${aria}">` +
    `${core}<span class="agg-meter__val">${val}</span>${word}</span>`
  );
}

export const AGG_METER_CSS = `
.agg-meter{
  --agg:0;
  --agg-c-calm:#7f97a3;
  --agg-c-mid:#d8964b;
  --agg-c-hot:#ff5500;
  --agg-c-none:#5d5d5d;
  --agg-c:var(--agg-c-none);
  display:inline-flex; align-items:center; gap:5px;
  vertical-align:middle; line-height:1; white-space:nowrap;
}
.agg-meter[data-band="calm"]{ --agg-c:var(--agg-c-calm); }
.agg-meter[data-band="mid"]{ --agg-c:var(--agg-c-mid); }
.agg-meter[data-band="hot"]{ --agg-c:var(--agg-c-hot); }
.agg-meter__val{
  font-family:${FONT_MONO};
  font-weight:600; color:#d6d6d6; font-variant-numeric:tabular-nums;
  letter-spacing:-0.02em; transition:color .25s linear;
}
.agg-meter[data-band="hot"] .agg-meter__val{ color:var(--agg-c-hot); }
.agg-meter[data-band="none"] .agg-meter__val,
.agg-meter[data-loading] .agg-meter__val{ color:#8a8a8a; font-weight:500; }
.agg-meter__word{ font-size:.86em; font-weight:500; color:#a3a3a3; }


.agg-meter--bar .agg-meter__track{
  position:relative; overflow:hidden; border-radius:999px;
  background:rgba(255,255,255,.1);
}
.agg-meter--bar .agg-meter__fill{
  display:block; height:100%; border-radius:inherit;
  width:calc(var(--agg) * 100%);
  background:var(--agg-c);
  background:linear-gradient(90deg, color-mix(in oklab, var(--agg-c) 55%, #8d979c), var(--agg-c));
  transition:width .55s cubic-bezier(.22,.8,.35,1), background-color .25s linear;
}


.agg-meter--arc svg{ display:block; transform:rotate(135deg); flex-shrink:0; }
.agg-meter--arc .agg-meter__ring,
.agg-meter--arc .agg-meter__arc{ fill:none; stroke-width:3; }
.agg-meter--arc .agg-meter__ring{ stroke:rgba(255,255,255,.1); stroke-dasharray:75 100; }
.agg-meter--arc .agg-meter__arc{
  stroke:var(--agg-c); stroke-linecap:round;
  stroke-dasharray:calc(var(--agg) * 75) 100;
  transition:stroke-dasharray .6s cubic-bezier(.22,.8,.35,1), stroke .25s linear;
}
.agg-meter--arc[data-band="none"] .agg-meter__arc{ stroke-dasharray:0 100; }


.agg-meter--dot .agg-meter__pip{
  position:relative; border-radius:50%; flex-shrink:0;
  background:var(--agg-c);
  box-shadow:0 0 0 2.5px color-mix(in srgb, var(--agg-c) 22%, transparent);
  transition:background-color .25s linear, box-shadow .25s linear;
}
.agg-meter--dot[data-band="hot"] .agg-meter__pip::after{
  content:""; position:absolute; inset:0; border-radius:inherit;
  background:inherit; opacity:.55;
  animation:agg-pulse 1.9s cubic-bezier(.3,0,.6,1) infinite;
}
@keyframes agg-pulse{
  0%{ transform:scale(1); opacity:.55; }
  70%,100%{ transform:scale(2.1); opacity:0; }
}


.agg-meter--xs{ gap:4px; }
.agg-meter--xs .agg-meter__val{ font-size:9.5px; }
.agg-meter--xs .agg-meter__track{ width:26px; height:3px; }
.agg-meter--xs svg{ width:13px; height:13px; }
.agg-meter--xs .agg-meter__pip{ width:6px; height:6px; }
.agg-meter--s .agg-meter__val{ font-size:10.5px; }
.agg-meter--s .agg-meter__track{ width:36px; height:4px; }
.agg-meter--s svg{ width:16px; height:16px; }
.agg-meter--s .agg-meter__pip{ width:7px; height:7px; }
.agg-meter--m{ gap:7px; }
.agg-meter--m .agg-meter__val{ font-size:14px; }
.agg-meter--m .agg-meter__track{ width:64px; height:5px; }
.agg-meter--m svg{ width:24px; height:24px; }
.agg-meter--m .agg-meter__pip{ width:9px; height:9px; }

@media (prefers-reduced-motion: reduce){
  .agg-meter__fill, .agg-meter__arc, .agg-meter__pip, .agg-meter__val{ transition:none; }
  .agg-meter--dot[data-band="hot"] .agg-meter__pip::after{ animation:none; }
}
`;

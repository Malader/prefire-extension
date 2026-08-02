// FACEIT-style level ring: a 270-degree arc with the level number inside,
// coloured by tier the way FACEIT's own badges are (1 grey, 2-3 green, 4-7
// yellow, 8-9 orange, 10 red). The arc fill is level/10.

import { t } from "../shared/i18n";

export type LevelRingSize = "s" | "m";

function tierClass(level: number): string {
  if (level >= 10) return "t10";
  if (level >= 8) return "t89";
  if (level >= 4) return "t47";
  if (level >= 2) return "t23";
  return "t1";
}

/** The level ring's HTML. Returns an empty string when the level is unknown. */
export function levelRingHtml(
  level: number | null | undefined,
  size: LevelRingSize = "m",
): string {
  if (level == null || !Number.isFinite(level)) return "";
  const lvl = Math.max(1, Math.min(10, Math.round(level)));
  const aria = t("level.aria", { n: lvl });
  return (
    `<span class="lvl-ring lvl-ring--${size} ${tierClass(lvl)}" role="img"` +
    ` aria-label="${aria}" title="${aria}" style="--lvl-frac:${lvl / 10}">` +
    `<svg viewBox="0 0 24 24" aria-hidden="true">` +
    `<circle class="lvl-ring__bg" pathLength="100" cx="12" cy="12" r="9"/>` +
    `<circle class="lvl-ring__fg" pathLength="100" cx="12" cy="12" r="9"/>` +
    `</svg><span class="lvl-ring__n">${lvl}</span></span>`
  );
}

/** Ring styles, concatenated with overlay.css in overlay-shell.ts. */
export const LEVEL_RING_CSS = `
.lvl-ring{
  --lvl-c:#9a9a9a;
  position:relative; display:inline-flex; align-items:center; justify-content:center;
  flex-shrink:0; line-height:1;
}
.lvl-ring.t1{ --lvl-c:#dfdfdf; }
.lvl-ring.t23{ --lvl-c:#1ce400; }
.lvl-ring.t47{ --lvl-c:#ffc800; }
.lvl-ring.t89{ --lvl-c:#ff6309; }
.lvl-ring.t10{ --lvl-c:#fe1f00; }
.lvl-ring svg{ display:block; transform:rotate(135deg); }
.lvl-ring__bg, .lvl-ring__fg{ fill:none; stroke-width:3.2; }
.lvl-ring__bg{ stroke:rgba(255,255,255,.12); stroke-dasharray:75 100; }
.lvl-ring__fg{
  stroke:var(--lvl-c); stroke-linecap:round;
  stroke-dasharray:calc(var(--lvl-frac, 0) * 75) 100;
}
.lvl-ring__n{
  position:absolute;
  font-family:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace;
  font-weight:700; color:var(--lvl-c);
}
.lvl-ring--m{ width:26px; height:26px; }
.lvl-ring--m svg{ width:26px; height:26px; }
.lvl-ring--m .lvl-ring__n{ font-size:10px; }
.lvl-ring--s{ width:19px; height:19px; }
.lvl-ring--s svg{ width:19px; height:19px; }
.lvl-ring--s .lvl-ring__n{ font-size:8px; }
`;

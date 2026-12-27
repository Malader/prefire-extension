import { escapeHtml } from "../../shared/sanitize";
import { t } from "../../shared/i18n";
import { FONT_MONO, FONT_SANS } from "../../shared/fonts";
import { FORM_ATTR, FORM_POPOVER_ID } from "../shared/injected-attrs";
import {
  ACTIVITY_PATHS,
  FLAME_PATHS,
  TREND_DOWN_PATHS,
  TREND_UP_PATHS,
  ZIGZAG_PATHS,
  svgIcon,
} from "../shared/lucide";
import { spreadClass, tierClass } from "./stat-tiers";
import type { FormVerdict, RecentForm } from "./recent-form";

const VERDICT_ICONS: Readonly<Record<FormVerdict, string>> = {
  hot: FLAME_PATHS,
  good: TREND_UP_PATHS,
  steady: ACTIVITY_PATHS,
  cold: TREND_DOWN_PATHS,
  shaky: ZIGZAG_PATHS,
};

const VERDICT_WORDS = {
  hot: "form.hot",
  good: "form.good",
  steady: "form.steady",
  cold: "form.cold",
  shaky: "form.shaky",
} as const;

function periodLabel(days: number): string {
  if (days <= 0) return t("form.periodToday");
  if (days === 1) return t("form.periodYesterday");
  if (days < 7) return t("form.periodDays", { n: days });
  if (days < 30) return t("form.periodWeeks", { n: Math.floor(days / 7) });
  return t("form.periodLongAgo");
}

export const FORM_CSS = `
.fc {
  all:unset; box-sizing:border-box; cursor:pointer; position:relative;
  flex:none;
  display:inline-flex; align-items:center; gap:5px;
  white-space:nowrap; -webkit-user-select:none; user-select:none;
  border:1px solid; border-radius:4px; padding:3px 6px;
  font-family:${FONT_SANS}; font-size:10.5px; font-weight:700; line-height:14px;
  font-variant-numeric:tabular-nums;

  min-height:24px;
  -webkit-font-smoothing:antialiased;

  transition:background-color .15s linear, border-color .15s linear,
             transform .12s ease;
}

.fc:active { transform:scale(0.96); }
.fc:focus-visible { outline:2px solid #ffa161; outline-offset:2px; }

.fc::after { content:""; position:absolute; inset:-5px 0; }
@media (prefers-reduced-motion: reduce){ .fc { transition:none; } }
.fc svg { flex:none; display:block; }

.fc .per { opacity:.85; font-weight:600; }

.fc { background:#1e1e1e; border-color:var(--ve, var(--v)); color:var(--v); }

.fc:hover {
  background:#242424;
  border-color:color-mix(in srgb, var(--ve, var(--v)) 78%, #fff);
}

.fc.hot { --v:#ff6a1f; }
.fc.good { --v:#6fbf73; }
.fc.steady { --v:#c9c9c9; --ve:rgba(255,255,255,.34); }
.fc.shaky { --v:#ffb800; }
.fc.cold { --v:#d9534f; }

.fc.plain { --v:#a7a7a7; --ve:rgba(255,255,255,.24); }
`;

const POP_CSS = `
:host { all: initial; }
.fp {
  position:fixed; width:236px; max-width:calc(100vw - 16px); max-height:calc(100dvh - 16px); box-sizing:border-box;
  background:#121212; border:1px solid rgba(255,255,255,.12); border-radius:8px;
  box-shadow:
    0 1px 2px rgba(0,0,0,.3),
    0 8px 24px rgba(0,0,0,.4),
    0 24px 60px rgba(0,0,0,.55);
  z-index:2147483647;
  font-family:${FONT_SANS}; color:#fff; overflow:hidden;
  display:flex; flex-direction:column;
  -webkit-font-smoothing:antialiased;

  opacity:0; transform:translateY(-4px);
  transition:opacity .12s cubic-bezier(0.2, 0, 0, 1),
             transform .12s cubic-bezier(0.2, 0, 0, 1);
}
.fp.in { opacity:1; transform:none; }
@media (prefers-reduced-motion: reduce){
  .fp { transition:none; opacity:1; transform:none; }
}
.fp-head {
  display:flex; align-items:center; gap:8px;
  padding:10px 12px; background:#1e1e1e;
  border-bottom:1px solid rgba(255,255,255,.06);
}
.fp-head svg { flex:none; display:block; }
.fp-verdict { font-size:13px; font-weight:650; letter-spacing:-.01em; }

.fp-tot {
  margin-left:auto; flex:none;
  display:flex; flex-direction:column; align-items:flex-end; gap:2px;
  font-family:${FONT_MONO}; font-variant-numeric:tabular-nums;
  letter-spacing:-.02em;
}
.fp-count { font-size:11px; font-weight:600; color:#a7a7a7; }
.fp-wl { font-size:10px; font-weight:600; color:#5f5f5f; }
.fp-wl b { font-weight:700; }
.fp-wl .w { color:#6fbf73; }
.fp-wl .l { color:#d9534f; }

.fp-head.hot { color:#ff6a1f; }
.fp-head.good { color:#6fbf73; }
.fp-head.steady { color:#c9c9c9; }
.fp-head.shaky { color:#ffb800; }
.fp-head.cold { color:#d9534f; }
.fp-head.plain { color:#a7a7a7; }
.fp-group { padding:6px 0; }
.fp-group + .fp-group { border-top:1px solid rgba(255,255,255,.06); }
.fp-row {
  display:flex; align-items:center; gap:10px;
  padding:4px 12px; font-size:11px; line-height:16px;
}
.fp-label { color:#a7a7a7; font-weight:700; }
.fp-val {
  margin-left:auto; flex:none;
  font-family:${FONT_MONO}; font-variant-numeric:tabular-nums;
  font-size:12px; font-weight:600; letter-spacing:-.02em;
}

.rs-good { color:#6fbf73; }
.rs-warn { color:#ffb800; }
.rs-bad { color:#d9534f; }
.rs-best {
  background:linear-gradient(90deg,#ff7300,#fcd92a);
  -webkit-text-fill-color:transparent; color:#0000;
  -webkit-background-clip:text; background-clip:text;
}
`;

function tierOf(form: RecentForm): FormVerdict | "plain" {
  return form.verdict ?? "plain";
}

function rowHtml(
  label: string,
  value: number | null,
  format: (v: number) => string,
  cls: string,
): string {
  const text = value === null ? "—" : format(value);
  return (
    `<div class="fp-row"><span class="fp-label">${escapeHtml(label)}</span>` +
    `<span class="fp-val${value === null ? "" : cls}">${escapeHtml(text)}</span></div>`
  );
}

let openPop: {
  host: HTMLElement;
  btn: HTMLElement;
  nickname: string;
  dispose: () => void;
} | null = null;

export function closeFormPopover(): void {
  if (!openPop) return;
  openPop.dispose();
  openPop.host.remove();
  openPop = null;
}

export function syncFormPopover(
  previous: Element | null,
  chip: HTMLElement | null,
  nickname: string,
  form: RecentForm | null | undefined,
): void {
  if (!openPop) return;
  if (chip && form && nickname === openPop.nickname && previous?.shadowRoot?.contains(openPop.btn)) {
    openFormPopover(chip, nickname, form);
  } else if (!openPop.btn.isConnected) {
    closeFormPopover();
  }
}

export function popoverTop(
  btn: {
    top: number;
    bottom: number;
  },
  popHeight: number,
  viewportHeight: number,
  margin = 8,
  gap = 6,
): number {
  const below = btn.bottom + gap;
  if (below + popHeight <= viewportHeight - margin) return below;
  const above = btn.top - gap - popHeight;
  return Math.max(margin, Math.min(above, viewportHeight - margin - popHeight));
}

export function popoverLeft(
  btnRight: number,
  popWidth: number,
  viewportWidth: number,
  margin = 8,
): number {
  return Math.min(
    Math.max(btnRight - popWidth, margin),
    Math.max(margin, viewportWidth - margin - popWidth),
  );
}

function place(pop: HTMLElement, btn: HTMLElement): void {
  if (!btn.isConnected) {
    closeFormPopover();
    return;
  }
  const r = btn.getBoundingClientRect();
  const w = pop.offsetWidth || 236;
  const h = pop.offsetHeight;
  pop.style.left = `${Math.round(popoverLeft(r.right, w, window.innerWidth))}px`;
  pop.style.top = `${Math.round(popoverTop(r, h, window.innerHeight))}px`;
}

function openFormPopover(btn: HTMLElement, nickname: string, form: RecentForm): void {
  closeFormPopover();

  const tier = tierOf(form);
  const host = document.createElement("div");
  host.id = FORM_POPOVER_ID;
  host.setAttribute(FORM_ATTR, "");

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = POP_CSS;

  const pop = document.createElement("div");
  pop.className = "fp";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", t("form.popoverAria", { name: nickname }));

  const verdictText = form.verdict ? t(VERDICT_WORDS[form.verdict]) : t("form.noVerdict");
  const headIcon = form.verdict ? svgIcon(VERDICT_ICONS[form.verdict], 14) : "";
  pop.innerHTML =
    `<div class="fp-head ${tier}">` +
    headIcon +
    `<span class="fp-verdict">${escapeHtml(verdictText)}</span>` +
    `<span class="fp-tot">` +
    `<span class="fp-count">${escapeHtml(t(form.capped ? "form.countCapped" : "form.count", { n: form.matches }))}</span>` +
    `<span class="fp-wl"><b class="w">${form.wins}</b>${escapeHtml(t("form.winShort"))}` +
    ` <b class="l">${form.losses}</b>${escapeHtml(t("form.lossShort"))}</span>` +
    `</span>` +
    `</div>` +
    `<div class="fp-group">` +
    rowHtml("K/D", form.kd, (v) => v.toFixed(2), tierClass("kd", form.kd ?? 0)) +
    rowHtml("K/R", form.kr, (v) => v.toFixed(2), tierClass("kr", form.kr ?? 0)) +
    rowHtml(t("form.winrate"), form.winrate, (v) => `${v}%`, tierClass("winrate", form.winrate ?? 0)) +
    rowHtml(t("form.rating"), form.rating, (v) => v.toFixed(2), tierClass("rating", form.rating ?? 0)) +
    `</div>` +
    (form.matches < 2
      ? ""
      : `<div class="fp-group">` +
        rowHtml(
          t("form.spreadKd"),
          form.kdSpread,
          (v) => `${v.toFixed(1)}%`,
          spreadClass(form.kdSpread ?? 0),
        ) +
        rowHtml(
          t("form.spreadKr"),
          form.krSpread,
          (v) => `${v.toFixed(1)}%`,
          spreadClass(form.krSpread ?? 0),
        ) +
        `</div>`);
  shadow.append(style, pop);
  document.body.appendChild(host);
  void pop.offsetHeight;
  pop.classList.add("in");

  const reposition = (): void => {
    const r = btn.getBoundingClientRect();
    if (btn.isConnected && (r.bottom < 0 || r.top > window.innerHeight)) {
      closeFormPopover();
      return;
    }
    place(pop, btn);
  };
  reposition();

  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => reposition()) : null;
  ro?.observe(pop);

  const onKeydown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") closeFormPopover();
  };

  const onDocClick = (e: MouseEvent): void => {
    const path: EventTarget[] = typeof e.composedPath === "function" ? e.composedPath() : [];
    for (const n of path) {
      if (n instanceof Element && n.hasAttribute(FORM_ATTR)) return;
    }
    const target = e.target;
    if (target instanceof Element && target.closest(`[${FORM_ATTR}]`)) return;
    closeFormPopover();
  };
  document.addEventListener("keydown", onKeydown);
  document.addEventListener("click", onDocClick);
  document.addEventListener("scroll", reposition, { capture: true, passive: true });
  window.addEventListener("resize", reposition, { passive: true });
  openPop = {
    host,
    btn,
    nickname,
    dispose: () => {
      ro?.disconnect();
      document.removeEventListener("keydown", onKeydown);
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("scroll", reposition, { capture: true });
      window.removeEventListener("resize", reposition);
    },
  };
}

export function buildFormChip(
  form: RecentForm | null | undefined,
  nickname: string,
): HTMLElement | null {
  if (!form) return null;
  const tier = tierOf(form);
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = `fc ${tier}`;
  chip.setAttribute(FORM_ATTR, "");

  const head = form.verdict
    ? svgIcon(VERDICT_ICONS[form.verdict], 13) +
      `<span>${escapeHtml(t(VERDICT_WORDS[form.verdict]))}</span>`
    : `<span>${escapeHtml(t(form.capped ? "form.countCapped" : "form.count", { n: form.matches }))}</span>`;
  chip.innerHTML = `${head}<span class="per">${escapeHtml(periodLabel(form.daysAgo))}</span>`;
  if (form.daysAgo >= 2 && form.daysAgo < 30) {
    const period = chip.querySelector<HTMLElement>(".per")!;
    period.dataset.short =
      form.daysAgo < 7
        ? t("hwm.agoDay", { n: form.daysAgo })
        : t("hwm.agoWeek", { n: Math.floor(form.daysAgo / 7) });
  }
  chip.setAttribute(
    "title",
    t("form.chipTitle", {
      when: periodLabel(form.daysAgo),
      count: t(form.capped ? "form.countCapped" : "form.count", { n: form.matches }),
      w: form.wins,
      l: form.losses,
    }),
  );
  chip.setAttribute("aria-haspopup", "dialog");
  chip.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();

    const mine = openPop?.nickname === nickname;
    closeFormPopover();
    if (mine) return;
    openFormPopover(chip, nickname, form);
  });
  return chip;
}

export function clearFormUi(): void {
  closeFormPopover();
}

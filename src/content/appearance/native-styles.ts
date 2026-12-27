const brand = /rgba?\(255,\s*(75,\s*0|85,\s*0|97,\s*43)(?:,\s*([\d.]+))?\)/g;
const surface: Record<string, string> = {
  "rgb(6, 6, 6)": "--f-surface-level-0",
  "rgb(18, 18, 18)": "--f-surface-level-1",
  "rgb(29, 29, 29)": "--f-surface-level-2",
  "rgb(36, 36, 36)": "--f-surface-level-3",
  "rgb(46, 46, 46)": "--f-surface-level-4",
};

function themedRule(rule: CSSRule): string {
  if (
    rule instanceof CSSMediaRule ||
    (typeof CSSSupportsRule !== "undefined" && rule instanceof CSSSupportsRule)
  ) {
    const inner = Array.from(rule.cssRules, themedRule).join("");
    const name = rule instanceof CSSMediaRule ? "media" : "supports";
    return inner ? `@${name} ${rule.conditionText}{${inner}}` : "";
  }
  if (!(rule instanceof CSSStyleRule)) return "";
  const { selectorText, style } = rule;
  if (
    !style.cssText.includes("rgb") ||
    /SkillIcon|SkillLevel|RankIcon|StatusIndicator/.test(selectorText)
  )
    return "";
  const declarations: string[] = [];
  let solid = false;
  for (let index = 0; index < style.length; index++) {
    const prop = style.item(index);
    if (
      !/^(?:color|fill|stroke|background-image|box-shadow|[\w-]+-color)$/.test(prop) ||
      prop.startsWith("--")
    )
      continue;
    const value = style.getPropertyValue(prop);
    if (!value.includes("rgb") || value.includes("url(")) continue;
    const token = prop === "background-color" && surface[value];
    const next = token
      ? `var(${token})`
      : value.replace(brand, (_, rgb: string, alpha?: string) => {
          const foreground = prop === "color" || prop === "fill" || prop === "stroke";
          const tint = foreground
            ? "--pf-accent-text"
            : rgb.startsWith("97")
              ? "--pf-accent-hover"
              : selectorText.includes(":active")
                ? "--pf-accent-pressed"
                : "--pf-accent";
          if (alpha) return `color-mix(in srgb, var(${tint}) ${Number(alpha) * 100}%, transparent)`;
          if (prop === "background-color") solid = true;
          return `var(${tint})`;
        });
    if (value !== next)
      declarations.push(`${prop}:${next}${style.getPropertyPriority(prop) ? "!important" : ""}`);
  }
  if (solid && style.color !== "transparent") declarations.push("color:var(--pf-accent-ink)");
  return declarations.length ? `${selectorText}{${declarations.join(";")}}` : "";
}

export function watchNativeStyles(): () => void {
  const output = document.createElement("style");
  const cached = new WeakMap<CSSRule, string>();
  let sheets: CSSStyleSheet[] = [];
  let sizes: number[] = [];
  let frame = 0;
  let refresh = true;

  function sync(): void {
    frame = 0;
    if (refresh) {
      sheets = Array.from(
        document.querySelectorAll<HTMLStyleElement>("head style[data-styled]"),
      ).flatMap((node) => (node.sheet ? [node.sheet] : []));
      refresh = false;
      sizes = [];
    } else if (sheets.every((sheet, i) => sheet.cssRules.length === sizes[i])) return;
    sizes = sheets.map((sheet) => sheet.cssRules.length);

    const rules = sheets
      .map((sheet) =>
        Array.from(sheet.cssRules, (rule) => {
          let css = cached.get(rule);
          if (css === undefined) {
            css = themedRule(rule);
            cached.set(rule, css);
          }
          return css;
        }).join(""),
      )
      .join("");
    if (!rules) {
      output.remove();
      return;
    }
    const scoped = `@scope (html[data-pf-accent]) to (svg[data-level], [class*="SkillIcon"],
      [class*="RankIcon"], [data-disabled], :disabled, [aria-disabled="true"]) {${rules}}`;
    if (output.textContent !== scoped) output.textContent = scoped;
    if (!output.isConnected) (document.head ?? document.documentElement).append(output);
  }

  const observer = new MutationObserver((records) => {
    if (!refresh)
      refresh = records.some(
        ({ target }) =>
          target === document.head ||
          target === document.documentElement ||
          target instanceof HTMLStyleElement,
      );
    if (!frame) frame = requestAnimationFrame(sync);
  });
  sync();
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => {
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
    output.remove();
  };
}

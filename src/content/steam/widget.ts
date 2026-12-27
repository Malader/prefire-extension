import { STEAM_PROFILE_PATH } from "../../shared/constants";
import type { SteamFaceitPlayer } from "../../shared/messaging";
import type { SteamFaceitStats } from "../../shared/steam-stats";

export function ownerId(pathname: string): string | null {
  const path = STEAM_PROFILE_PATH.exec(pathname);
  if (!path) return null;
  const candidates = new Set<string>();
  if (path[1]) candidates.add(path[1]);
  for (const script of document.querySelectorAll("script:not([src])")) {
    const data = script.textContent?.match(/^\s*(?:var\s+)?g_rgProfileData\s*=\s*(\{.*\})\s*;?\s*$/m);
    if (!data) continue;
    try {
      const { steamid } = JSON.parse(data[1]);
      if (typeof steamid === "string" && /^\d{17}$/.test(steamid)) candidates.add(steamid);
    } catch {}
  }
  const avatar = document.querySelector<HTMLElement>(".profile_header .playerAvatar[data-miniprofile]");
  const account = avatar?.dataset.miniprofile;
  if (account && /^\d{1,10}$/.test(account) && Number(account) <= 0xffffffff) {
    candidates.add(String(76561197960265728n + BigInt(account)));
  }
  // During profile navigation the URL can change before the old avatar disappears.
  return candidates.size === 1 ? [...candidates][0] : null;
}

const css = `
  :host { display:block; margin:0 0 16px; min-width:0; max-width:320px; container-type:inline-size; }
  a {
    display:block; padding:13px min(6%, 14px); border-radius:5px;
    white-space:normal; overflow-wrap:anywhere;
    background:rgba(7,14,22,.58); color:#f3f6fa; text-decoration:none;
    font:14px/1.3 "Motiva Sans",Arial,sans-serif; font-variant-numeric:tabular-nums;
    transition:background-color .14s;
  }
  a:hover { background:rgba(27,52,72,.92); }
  a:focus-visible { outline:2px solid #66c0f4; outline-offset:2px; }
  header,section { display:flex; align-items:center; gap:10px; }
  .level {
    flex:none; position:relative; display:grid; place-items:center; width:38px; height:38px;
    color:var(--tier); font-size:17px; font-weight:800;
  }
  .level::before {
    content:""; position:absolute; inset:0; border-radius:50%;
    background:conic-gradient(from 220deg,currentColor var(--arc),#ffffff24 0 280deg,transparent 0);
    mask:radial-gradient(closest-side,transparent 79%,black 82%);
  }
  .name { flex:1; min-width:0; }
  .name strong { display:block; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  small { display:block; font-size:11px; color:#aac0d2; }
  .name small { font-size:10px; font-weight:bold; letter-spacing:1.2px; }
  .elo { text-align:right; font-size:16px; font-weight:bold; max-width:36%; }
  .elo small { font-size:10px; font-weight:normal; }
  .open { font-size:17px; color:#9cb9ce; }
  a:hover .open { color:#80d2ff; }
  section { justify-content:space-between; margin-top:11px; border-top:1px solid #ffffff1a; padding-top:9px; }
  section + section { margin-top:7px; border:0; padding:0; }
  section strong { flex:1; min-width:0; font-size:13px; }
  section small { font-weight:normal; margin-bottom:2px; }
  section strong:nth-child(2):not(:last-child) { text-align:center; }
  section strong:last-child:not(:only-child) { text-align:right; }
  @container (max-width:224px) {
    .open { display:none; }
    header,section { gap:6px; }
    .name small { letter-spacing:0; }
  }
  @container (max-width:185px) {
    header { display:grid; grid-template-columns:38px minmax(0,1fr); gap:4px 8px; }
    .level { grid-row:1 / span 2; }
    .elo, section strong { display:flex; flex-wrap:wrap; gap:4px; align-items:baseline; max-width:100%; }
    .elo small { order:1; }
    section { display:grid; grid-template-columns:minmax(0,1fr); }
    section strong { justify-content:space-between; }
  }
  @container (max-width:130px) {
    header { grid-template-columns:minmax(0,1fr); text-align:center; }
    .level { grid-row:auto; justify-self:center; max-width:100%; }
    .elo { justify-content:center; }
  }
  @media (prefers-reduced-motion:reduce) { a { transition:none; } }
`;

function node(tag: string, value = "", className = ""): HTMLElement {
  const element = document.createElement(tag);
  element.textContent = value;
  element.className = className;
  return element;
}

export function renderPlayer(host: HTMLElement, player: SteamFaceitPlayer): HTMLAnchorElement {
  const root = host.attachShadow({ mode: "open" });
  const link = document.createElement("a");
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.href = `https://www.faceit.com/en/players/${encodeURIComponent(player.nickname)}`;

  const header = node("header");
  const { level, nickname, elo } = player;
  const badge = node("span", String(level), "level");
  const tier =
    level === 10
      ? "#ff5042"
      : level >= 8
        ? "#ff821a"
        : level >= 4
          ? "#ffcf27"
          : level >= 2
            ? "#52dc58"
            : "#dfdfdf";
  badge.style.setProperty("--tier", tier);
  badge.style.setProperty("--arc", `${level * 28}deg`);
  badge.setAttribute("aria-label", `FACEIT LVL ${level}`);

  const name = node("span", "", "name");
  name.title = nickname;
  name.append(
    node("small", player.region ? `FACEIT · ${player.region}` : "FACEIT"),
    node("strong", nickname),
  );
  header.append(badge, name);
  if (elo != null) {
    const rating = node("span", String(elo), "elo");
    rating.append(node("small", "ELO"));
    header.append(rating);
  }
  const icon = node("span", "↗", "open");
  icon.setAttribute("aria-hidden", "true");
  header.append(icon);
  link.append(header);
  root.append(node("style", css), link);
  return link;
}

function updateRow(
  link: HTMLElement,
  name: "summary" | "details",
  metrics: [string, string | null][],
): void {
  let row = link.querySelector<HTMLElement>("section." + name);
  let next = row?.firstElementChild ?? null;
  for (const [label, value] of metrics) {
    if (next?.firstElementChild?.textContent === label) {
      if (value !== null && next.lastChild && next.lastChild.textContent !== value) {
        next.lastChild.textContent = value;
      }
      next = next.nextElementSibling;
    } else if (value !== null) {
      if (!row) {
        row = node("section", "", name);
        link.insertBefore(row, name === "summary" ? link.querySelector("section.details") : null);
      }
      const item = node("strong");
      item.append(node("small", label), value);
      row.insertBefore(item, next);
    }
  }
}

export function renderStats(link: HTMLElement, stats: Partial<SteamFaceitStats>): void {
  const { matches, winrate, kd, adr, hs, kr } = stats;
  updateRow(link, "summary", [
    [
      "Matches",
      matches != null && Number.isSafeInteger(matches) && matches >= 0 ? String(matches) : null,
    ],
    [
      "Win rate",
      winrate != null && Number.isFinite(winrate) && winrate >= 0 && winrate <= 100
        ? winrate + "%"
        : null,
    ],
    ["K/D", kd != null && Number.isFinite(kd) && kd >= 0 ? kd.toFixed(2) : null],
  ]);
  updateRow(link, "details", [
    ["ADR", adr != null && Number.isFinite(adr) && adr >= 0 ? adr.toFixed(1) : null],
    ["HS", hs != null && Number.isFinite(hs) && hs >= 0 && hs <= 100 ? Math.round(hs) + "%" : null],
    ["K/R", kr != null && Number.isFinite(kr) && kr >= 0 ? kr.toFixed(2) : null],
  ]);
}

import { t } from "../../shared/i18n";
import { FONT_SANS } from "../../shared/fonts";
import { SERVER_PING_ATTR } from "../shared/injected-attrs";
import { sendMessage } from "../../shared/messaging";
import type { ServerPingResult } from "../../shared/server-ping";
import {
  formatPingValue,
  normalizeLocationKey,
  pingQuality,
  probeHostForLocation,
} from "../../shared/server-ping";
import { extractConnectCommand } from "./connect-copy";
import { hasVotableArt, isVisible } from "./position-picker";

export { SERVER_PING_ATTR };
const CARD_SELECTOR = '[class*="styles__HolderDiv"]';
const NAME_SELECTOR = '[class*="styles__Name"]';
const SCAN_INTERVAL_MS = 3000;
const CONNECT_ADDR_RE = /\bconnect\s+((?:\d{1,3}\.){3}\d{1,3}):(\d{2,5})/i;
const CSS = `
:host { all: initial; }
.pf-ping {
  display:inline-flex; align-items:baseline; gap:3px;
  margin-left:10px; padding:2px 7px;
  border-radius:4px;
  background:rgba(255,255,255,.06);
  font-family:${FONT_SANS};
  font-variant-numeric:tabular-nums;
  -webkit-font-smoothing:antialiased;
  line-height:1.1; white-space:nowrap;
  vertical-align:middle;
}
.pf-ping-value { font-size:12px; font-weight:700; }
.pf-ping-unit { font-size:10px; font-weight:600; color:#a7a7a7; letter-spacing:.02em; }
.q-great { color:#62c16e; }
.q-ok { color:#e5b647; }
.q-bad { color:#ff6c6c; }
.q-none { color:#a7a7a7; font-weight:500; }
`;

export interface LocationCard {
  card: HTMLElement;
  name: string;
  key: string;
}

export function findLocationCards(root: ParentNode): LocationCard[] {
  const out: LocationCard[] = [];
  for (const card of Array.from(root.querySelectorAll<HTMLElement>(CARD_SELECTOR))) {
    const name = card.querySelector(NAME_SELECTOR)?.textContent?.trim() ?? "";
    const key = normalizeLocationKey(name);
    if (!key) continue;
    if (!isVisible(card) || hasVotableArt(card)) continue;
    out.push({ card, name, key });
  }
  return out;
}

export function readServerAddress(root: ParentNode): {
  ip: string;
  port: number;
} | null {
  const cmd = extractConnectCommand(root);
  if (!cmd) return null;
  const m = CONNECT_ADDR_RE.exec(cmd);
  if (!m) return null;
  return { ip: m[1], port: Number(m[2]) };
}

type PingState =
  | {
      phase: "measuring";
    }
  | {
      phase: "done";
      result: ServerPingResult;
    }
  | {
      phase: "empty";
    };

function badgeHtml(state: PingState): string {
  if (state.phase === "measuring") {
    return `<span class="pf-ping-value q-none">···</span>`;
  }
  if (state.phase === "empty") {
    return `<span class="pf-ping-value q-none">—</span>`;
  }
  const q = pingQuality(state.result.rttMs);
  return (
    `<span class="pf-ping-value q-${q}">${formatPingValue(state.result)}</span>` +
    `<span class="pf-ping-unit">${t("ping.unit")}</span>`
  );
}

function badgeTitle(state: PingState, name: string): string {
  if (state.phase === "measuring") return t("ping.measuring");
  if (state.phase === "empty") return t("ping.unavailable", { location: name });
  return state.result.source === "server"
    ? t("ping.titleServer", { target: state.result.target })
    : t("ping.titleRegion", { location: name, target: state.result.target });
}

export interface ServerPingHandle {
  destroy(): void;
}

export function mountServerPingBadge(): ServerPingHandle {
  let destroyed = false;
  let rafHandle: number | null = null;
  const states = new Map<string, PingState>();
  const request = (
    reqKey: string,
    name: string,
    addr: {
      ip: string;
      port: number;
    } | null,
  ) => {
    if (states.has(reqKey)) return;
    if (!addr && !probeHostForLocation(name)) {
      states.set(reqKey, { phase: "empty" });
      return;
    }
    states.set(reqKey, { phase: "measuring" });
    void sendMessage({
      kind: "measure_ping",
      location: name,
      server: addr,
    }).then((res) => {
      if (destroyed) return;
      const data = res.ok ? res.data : null;
      states.set(reqKey, data ? { phase: "done", result: data } : { phase: "empty" });
      schedule();
    });
  };

  const apply = (): void => {
    if (destroyed) return;
    const cards = findLocationCards(document);
    const stale = new Set(document.querySelectorAll<HTMLElement>(`[${SERVER_PING_ATTR}]`));
    const addr = cards.length === 1 ? readServerAddress(document) : null;
    for (const { card, name, key } of cards) {
      const reqKey = addr ? `${key}@${addr.ip}:${addr.port}` : key;
      request(reqKey, name, addr);

      const state = states.get(reqKey) ?? { phase: "measuring" };
      const phase =
        state.phase === "done"
          ? `${state.phase}:${state.result.source}:${state.result.target}:${Math.round(state.result.rttMs)}`
          : state.phase;

      const stamp = `${reqKey}:${phase}`;
      const existing = card.querySelector<HTMLElement>(`[${SERVER_PING_ATTR}]`);
      if (existing) stale.delete(existing);
      if (existing?.getAttribute(SERVER_PING_ATTR) === stamp) continue;
      existing?.remove();

      const nameEl = card.querySelector<HTMLElement>(NAME_SELECTOR);
      if (!nameEl) continue;
      const host = document.createElement("span");
      host.setAttribute(SERVER_PING_ATTR, stamp);
      host.title = badgeTitle(state, name);

      const shadow = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = CSS;

      const wrap = document.createElement("span");
      wrap.className = "pf-ping";
      wrap.innerHTML = badgeHtml(state);
      shadow.append(style, wrap);
      nameEl.insertAdjacentElement("afterend", host);
    }
    for (const badge of stale) badge.remove();
  };

  const schedule = (): void => {
    if (destroyed || rafHandle !== null) return;
    rafHandle = window.requestAnimationFrame(() => {
      rafHandle = null;
      apply();
    });
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.body ?? document.documentElement, {
    childList: true,
    subtree: true,
  });

  const intervalId = window.setInterval(apply, SCAN_INTERVAL_MS);
  apply();
  return {
    destroy(): void {
      destroyed = true;
      observer.disconnect();
      window.clearInterval(intervalId);
      if (rafHandle !== null) window.cancelAnimationFrame(rafHandle);
      document.querySelectorAll(`[${SERVER_PING_ATTR}]`).forEach((e) => e.remove());
    },
  };
}

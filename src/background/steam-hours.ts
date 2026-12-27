import type { SteamHoursResult } from "../shared/messaging";

const STORAGE_KEY = "prefire.steamHours.v1";
const MAX_ENTRIES = 128;
const MAX_ACTIVE = 3;
const MAX_PENDING = 30;
const MAX_PROFILE_BYTES = 2 * 1024 * 1024;
const DECAPI_BUDGET_KEY = "prefire.decapiRate.v1";
const DECAPI_WINDOW = 60_000;
const DECAPI_LIMIT = 15;
const HOUR = 60 * 60 * 1000;
const TTL = { ok: 12 * HOUR, unavailable: HOUR };

type Source = "steam" | "decapi";
const ORIGIN = "https://steamcommunity.com";
const PAGES = ["gamecards/730", "", "recommended/730"] as const;

type Page = (typeof PAGES)[number];

function playtime(text: string | undefined): number | null {
  // A review can include both current hours and the hours at review time.
  const value = text
    ?.replace(/&nbsp;|&#160;/gi, " ")
    .trim()
    .match(
      /(?:^|\/)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s+(hrs?|hours?|mins?|minutes?)\s+on record\s*(?:$|\()/i,
    );
  if (!value) return null;
  const duration = Number(value[1].replace(/,/g, ""));
  if (!Number.isFinite(duration)) return null;
  return value[2].toLowerCase().startsWith("m") ? duration / 60 : duration;
}

function readHours(
  html: string,
  page: Page,
  id: string,
):
  | SteamHoursResult
  | {
      status: "private";
    } {
  const markup = html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
  if (/<div\s+class=["']profile_private_info["']/i.test(markup)) return { status: "private" };
  let hours: number | null = null;
  if (page === "gamecards/730") {
    if (!/\bbadge_gamecard_page\b/.test(markup)) return { status: "error" };
    hours = playtime(markup.match(/<div\s+class=["']badge_title_stats_playtime["']\s*>([^<]*)/i)?.[1]);
  } else if (page === "recommended/730") {
    const owner = markup.match(/id=["']commentthread_Recommendation_(\d{17})_(\d+)_area["']/);
    if (owner && (owner[1] !== id || owner[2] !== "730")) return { status: "error" };
    if (!/href=["']https:\/\/steamcommunity\.com\/app\/730\/?["']/i.test(markup))
      return { status: "unavailable" };
    hours = playtime(markup.match(/<div\s+class=["']playTime["']\s*>([^<]*)/i)?.[1]);
  } else {
    const owner = html.match(
      /\bg_rgProfileData\s*=\s*\{\s*"url"\s*:\s*"[^"\n]*"\s*,\s*"steamid"\s*:\s*"(\d{17})"/,
    );
    if (owner && owner[1] !== id) return { status: "error" };
    if (!/class=["'][^"']*\b(?:profile_page|profile_leftcol)\b[^"']*["']/i.test(markup))
      return { status: "error" };
    for (const card of markup.split(/<div\s+class=["']recent_game["']\s*>/i).slice(1)) {
      const capsule = card.match(
        /<div\s+class=["']game_info_cap\s*["']\s*>\s*<a\s+href=["']https:\/\/steamcommunity\.com\/app\/(\d+)\/?["']/i,
      );
      if (capsule?.[1] !== "730") continue;
      const header = card
        .slice(capsule.index)
        .split(/<div\s+class=["'](?:game_name|game_info_stats)["']/i, 1)[0];
      hours = playtime(header.match(/<div\s+class=["']game_info_details["']\s*>([^<]*)/i)?.[1]);
      break;
    }
  }
  return hours === null ? { status: "unavailable" } : { status: "ok", hours };
}

async function readText(response: Response, maxBytes: number): Promise<string | null> {
  if (!response.body || Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = "";
  let bytes = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) return html + decoder.decode();
    bytes += chunk.value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      return null;
    }
    html += decoder.decode(chunk.value, { stream: true });
  }
}

const retryAfter: Record<Source, number> = { steam: 0, decapi: 0 };

function recordRateLimit(source: Source, response: Response): number {
  const header = response.headers.get("retry-after") ?? "";
  const now = Date.now();
  const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now;
  const wait = Number.isFinite(delay) ? Math.max(1000, delay) : 60000;
  retryAfter[source] = Math.max(retryAfter[source], now + wait);
  return retryAfter[source];
}

async function fetchSteamHours(id: string): Promise<SteamHoursResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  const seen = new Set<Page>();
  let vanity: string | undefined;
  try {
    for (const page of PAGES) {
      if (seen.has(page)) continue;
      if (Date.now() < retryAfter.steam) return { status: "rate_limited", retryAt: retryAfter.steam };
      const path = page ? "/" + page : "";
      const response = await fetch(ORIGIN + "/profiles/" + id + path + "/?l=english", {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "follow",
        headers: { "Accept-Language": "en-US,en;q=0.9" },
        cache: "no-store",
        signal: controller.signal,
      });
      if (response.status === 429) {
        const retryAt = recordRateLimit("steam", response);
        await saveBudget();
        return { status: "rate_limited", retryAt };
      }
      if (response.status === 404) {
        await response.body?.cancel();
        continue;
      }
      if (!response.ok || !response.headers.get("content-type")?.toLowerCase().includes("text/html")) {
        return { status: "error" };
      }
      const url = new URL(response.url);
      if (url.origin !== ORIGIN || url.username || url.password) return { status: "error" };
      const [, space, handle, ...tail] = url.pathname.replace(/\/$/, "").split("/");
      if (space === "id" && /^[\w-]+$/.test(handle) && (!vanity || handle === vanity)) vanity = handle;
      else if (space !== "profiles" || handle !== id) return { status: "error" };
      // Several Steam pages redirect to the profile. Parse the page that actually loaded.
      const landed = tail.join("/");
      if (landed !== page && landed !== "") {
        await response.body?.cancel();
        continue;
      }
      if (seen.has(landed)) {
        await response.body?.cancel();
        continue;
      }
      seen.add(landed);

      const html = await readText(response, MAX_PROFILE_BYTES);
      if (html === null) return { status: "error" };
      const result = readHours(html, landed, id);
      if (result.status === "private") return { status: "unavailable" };
      if (result.status !== "unavailable") return result;
    }
    return { status: "unavailable" };
  } catch {
    return { status: "error" };
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

interface Entry {
  id: string;
  source: Source;
  result: SteamHoursResult;
  until: number;
}
const cache = new Map<string, Entry>();
const inFlight = new Map<string, Promise<SteamHoursResult>>();
const waiting: Array<() => void> = [];
let active = 0;
let hydration: Promise<void> | undefined;
let writing = Promise.resolve();
let decapiCalls: number[] = [];

function saveBudget(): Promise<void> {
  writing = writing.then(async () => {
    try {
      await chrome.storage.local.set({
        [DECAPI_BUDGET_KEY]: {
          times: decapiCalls,
          until: retryAfter.decapi,
          steamUntil: retryAfter.steam,
        },
      });
    } catch {}
  });
  return writing;
}

function nextDecapiSlot(now: number): number {
  decapiCalls = decapiCalls.filter((time) => time > now - DECAPI_WINDOW);

  const local = decapiCalls.length >= DECAPI_LIMIT ? Math.min(...decapiCalls) + DECAPI_WINDOW : 0;
  return Math.max(local, retryAfter.decapi);
}

async function fetchDecapiHours(id: string): Promise<SteamHoursResult> {
  const now = Date.now();
  const slot = nextDecapiSlot(now);
  if (now < slot) return { status: "rate_limited", retryAt: slot };
  decapiCalls.push(now);

  // Count the attempt before sending it so a worker restart cannot reset the window.
  const reserved = saveBudget();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`https://decapi.me/steam/hours/${id}/730?format=%25s&round=4`, {
      mode: "cors",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.status === 429) {
      recordRateLimit("decapi", response);
      await saveBudget();
      return { status: "rate_limited", retryAt: nextDecapiSlot(Date.now()) };
    }
    if (
      response.status !== 200 ||
      response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "text/plain"
    ) {
      return { status: "error" };
    }
    const body = await readText(response, 4096);
    if (body === null) return { status: "error" };
    const text = body.trim();
    if (
      text.startsWith("Cannot retrieve player information from a private/friends-only profile") ||
      text.startsWith("The player does not seem to own the specified game")
    ) {
      return { status: "unavailable" };
    }
    if (!/^\d+(?:\.\d+)?$/.test(text)) return { status: "error" };
    const hours = Number(text);
    return Number.isFinite(hours) ? { status: "ok", hours } : { status: "error" };
  } catch {
    return { status: "error" };
  } finally {
    clearTimeout(timer);
    controller.abort();
    await reserved;
  }
}

async function restoreCache(): Promise<void> {
  try {
    const stored = await chrome.storage.local.get([STORAGE_KEY, DECAPI_BUDGET_KEY]);
    const budget = stored[DECAPI_BUDGET_KEY];
    const now = Date.now();
    if (Array.isArray(budget?.times)) {
      decapiCalls = budget.times
        .slice(-DECAPI_LIMIT)
        .filter((time: number) => Number.isFinite(time) && time > now - DECAPI_WINDOW && time <= now);
    }
    if (Number.isSafeInteger(budget?.until) && budget.until > now) {
      retryAfter.decapi = budget.until;
    }
    if (Number.isSafeInteger(budget?.steamUntil) && budget.steamUntil > now) {
      retryAfter.steam = budget.steamUntil;
    }
    const saved = stored[STORAGE_KEY];
    const raw = Array.isArray(saved) ? saved : saved?.entries;
    if (!Array.isArray(raw)) return;
    for (const entry of raw.slice(-MAX_ENTRIES)) {
      if (
        !entry ||
        typeof entry.id !== "string" ||
        !/^\d{17}$/.test(entry.id) ||
        !Number.isFinite(entry.until) ||
        entry.until <= Date.now() ||
        entry.until > Date.now() + TTL.ok
      )
        continue;
      const source = entry.source ?? "steam";
      if (source !== "steam" && source !== "decapi") continue;
      const result = entry.result;
      // Older records lack a source. Keep confirmed hours but recheck missing values.
      if (Array.isArray(saved) && result?.status !== "ok") continue;
      if (
        result?.status !== "unavailable" &&
        !(result?.status === "ok" && Number.isFinite(result.hours) && result.hours >= 0)
      )
        continue;
      cache.set(source + ":" + entry.id, { id: entry.id, source, until: entry.until, result });
    }
  } catch {}
}

async function load(id: string, source: Source): Promise<SteamHoursResult> {
  await (hydration ??= restoreCache());

  const key = source + ":" + id;
  const hit = cache.get(key);
  const now = Date.now();
  if (hit?.result.status === "ok" && hit.until > now) return hit.result;
  if (source === "decapi") {
    const savedSteam = cache.get("steam:" + id);
    if (savedSteam?.result.status === "ok" && savedSteam.until > now) return savedSteam.result;
  }
  if (hit && hit.until > now) return hit.result;
  if (active < MAX_ACTIVE) active++;
  else await new Promise<void>((ready) => waiting.push(ready));
  let result: SteamHoursResult;
  try {
    result = source === "decapi" ? await fetchDecapiHours(id) : await fetchSteamHours(id);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
  if (result.status !== "ok" && result.status !== "unavailable") return result;
  cache.delete(key);
  cache.set(key, { id, source, result, until: Date.now() + TTL[result.status] });
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  writing = writing.then(async () => {
    const entries = Array.from(cache.values()).filter((entry) => entry.until > Date.now());
    try {
      await chrome.storage.local.set({ [STORAGE_KEY]: { entries } });
    } catch {}
  });
  await writing;
  return result;
}

export function getSteamHours(steamId64: string, source: Source): Promise<SteamHoursResult> {
  if (typeof steamId64 !== "string" || !/^\d{17}$/.test(steamId64)) {
    return Promise.resolve({ status: "unavailable" });
  }
  if (source !== "steam" && source !== "decapi") return Promise.resolve({ status: "error" });
  const key = source + ":" + steamId64;
  const pending = inFlight.get(key);
  if (pending) return pending;
  if (inFlight.size >= MAX_PENDING) return Promise.resolve({ status: "error" });
  const request = load(steamId64, source).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

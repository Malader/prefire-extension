import type { ExtensionSettings } from "../shared/messaging";
import { sendMessage } from "../shared/messaging";
import { normalizeBackendUrl } from "../shared/url";
import {
  AUTO_ACCEPT_DELAY_DEFAULT_SECONDS,
  AUTO_ACCEPT_DELAY_MAX_SECONDS,
  AUTO_ACCEPT_DELAY_MIN_SECONDS,
  DISCORD_URL,
  GITHUB_URL,
  ONLINE_POLL_INTERVAL_MS,
  SETTINGS_STORAGE_KEY,
  SITE_URL,
  TELEGRAM_URL,
} from "../shared/constants";
import {
  getLanguage,
  isLanguageCode,
  LANGUAGES,
  resolveLanguage,
  setLanguage,
  t,
  type MessageKey,
} from "../shared/i18n";
import { PICKER_MAPS, PICKER_MESSAGE_MAX } from "../shared/picker-maps";
import { readMapArt } from "../shared/map-art";

const $ = <T extends HTMLElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`missing element: ${sel}`);
  return el;
};

const devZone = $<HTMLDivElement>("#dev-zone");
const backendInput = $<HTMLInputElement>("#backend-url");
const pingBtn = $<HTMLButtonElement>("#ping-btn");
const saveBtn = $<HTMLButtonElement>("#save-btn");
const backendStatus = $<HTMLSpanElement>("#backend-status");
const saveStatus = $<HTMLSpanElement>("#save-status");
const privacyLink = $<HTMLAnchorElement>("#privacy-link");

// The backend URL field and its Test/Save buttons are visible only to
// developers: an unpacked build has no update_url in its manifest, while a store
// install does. Ordinary users never choose a backend; it is fixed to
// DEFAULT_BACKEND_URL.
const IS_DEV_INSTALL = !("update_url" in chrome.runtime.getManifest());
devZone.hidden = !IS_DEV_INSTALL;

// ─── Site and community links (sidebar footer) ───
// The addresses live in shared/constants.ts. The Discord icon follows
// DISCORD_URL: with an invite it is a normal link, exactly as it sits in the
// HTML, and an empty constant demotes it to a stub with no href, muted, with a
// "coming soon" tooltip. Neither state leaves a dead link behind.
const siteLink = $<HTMLAnchorElement>("#site-link");
const discordLink = $<HTMLAnchorElement>("#discord-link");
const telegramLink = $<HTMLAnchorElement>("#telegram-link");
const githubLink = $<HTMLAnchorElement>("#github-link");
siteLink.href = SITE_URL;
siteLink.textContent = SITE_URL.replace(/^https?:\/\//, "");
telegramLink.href = TELEGRAM_URL;
githubLink.href = GITHUB_URL;
if (DISCORD_URL) {
  discordLink.href = DISCORD_URL;
  discordLink.classList.remove("is-soon");
  discordLink.dataset.i18nAttr =
    "title:options.social.discord;aria-label:options.social.discord";
} else {
  discordLink.removeAttribute("href");
  discordLink.classList.add("is-soon");
  discordLink.dataset.i18nAttr =
    "title:options.social.discordSoon;aria-label:options.social.discordSoon";
}

// The privacy policy is served by the backend, so the link always points at the
// instance that actually processes the user's data.
function setPrivacyLink(backendUrl: string): void {
  try {
    privacyLink.href = new URL("/privacy", backendUrl).toString();
  } catch {
    // An invalid URL in the settings: keep the static fallback from the HTML.
  }
}

// ─── i18n ───
// Options text carries data-i18n hooks (see options.html); applyI18n() fills
// them from the active language. The <select> is populated from the LANGUAGES
// registry, so adding a language needs no change here.
const languageSelect = $<HTMLSelectElement>("#language-select");
const versionNote = document.querySelector<HTMLElement>("#version-note");

/** Localise the whole page from the active language (idempotent, re-runnable
 *  on a live language change). */
function applyI18n(): void {
  document.title = t("options.pageTitle");
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n as MessageKey);
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-html]").forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml as MessageKey);
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-attr]").forEach((el) => {
    // "attr:key;attr2:key2", set each named attribute from its message key.
    for (const pair of (el.dataset.i18nAttr ?? "").split(";")) {
      const [attr, key] = pair.split(":").map((s) => s.trim());
      if (attr && key) el.setAttribute(attr, t(key as MessageKey));
    }
  });
  if (versionNote) {
    versionNote.textContent = t("options.help.version", {
      v: chrome.runtime.getManifest().version,
    });
  }
  // The delay dropdown labels are localised too.
  rebuildDelayOptions();
}

/** Fill the language dropdown from the registry (native labels, not translated). */
function populateLanguageSelect(): void {
  languageSelect.replaceChildren(
    ...LANGUAGES.map((l) => {
      const opt = document.createElement("option");
      opt.value = l.code;
      opt.textContent = l.nativeLabel;
      return opt;
    }),
  );
}

// User picked a language → switch live, re-localise, and persist it.
languageSelect.addEventListener("change", () => {
  const code = languageSelect.value;
  if (!isLanguageCode(code)) return;
  setLanguage(code);
  applyI18n();
  void sendMessage({ kind: "set_settings", settings: { language: code } });
});

// ─── Section navigation ───
const railItems = document.querySelectorAll<HTMLButtonElement>(".opt-rail-item");
const sections = document.querySelectorAll<HTMLElement>(".opt-section");

function showSection(name: string): void {
  for (const item of railItems) {
    item.classList.toggle("is-active", item.dataset.section === name);
  }
  for (const sec of sections) {
    sec.classList.toggle("is-active", sec.dataset.section === name);
  }
}

for (const item of railItems) {
  item.addEventListener("click", () => {
    const name = item.dataset.section;
    if (name) showSection(name);
  });
}

// ─── UI preference controls ───
// ALL working controls are persisted in the TYPED settings (ExtensionSettings,
// through get_settings/set_settings), because content scripts read them and the
// source of truth has to be shared. There is no page-local settings bag any
// more: nothing at runtime read it, which caused a bug where a toggle was off
// but the overlay mounted anyway. Leftovers of the old bag are migrated once by
// migrateLegacyUiSettings in background/settings.ts.
// There are no coming-soon controls left on the page either.

// data-setting → a boolean ExtensionSettings key (.switch toggles).
const TYPED_SETTING_KEYS: Record<
  string,
  | "autoAcceptMatch"
  | "extensionEnabled"
  | "profileOverlayEnabled"
  | "roomScoutEnabled"
  | "hideAdsEnabled"
  | "roomStatsEnabled"
  | "haveWeMetEnabled"
  | "teamEloEnabled"
  | "autoCopyIpEnabled"
  | "regionFlagEnabled"
  | "mapPredictorEnabled"
  | "positionPickerEnabled"
> = {
  // Master kill-switch, the prominent toggle above all sections. OFF fully
  // disables the extension: content scripts tear down their UI live (they
  // watch this key via chrome.storage.onChanged) and the background refuses
  // every network message. get_settings/set_settings stay served, so this
  // page keeps working and can switch it back on.
  "extension-enabled": "extensionEnabled",
  "auto-accept-match": "autoAcceptMatch",
  // Feature switches of the two content-script surfaces; the entry points
  // gate on them live via the shared enabled-gate.
  "profile-enabled": "profileOverlayEnabled",
  "match-enabled": "roomScoutEnabled",
  // Match-room extras: each rides its own typed key so users can switch any
  // one of them off without losing the rest of the room UI.
  "room-stats": "roomStatsEnabled",
  "have-we-met": "haveWeMetEnabled",
  "team-elo": "teamEloEnabled",
  "auto-copy-ip": "autoCopyIpEnabled",
  "region-flag": "regionFlagEnabled",
  "map-predictor": "mapPredictorEnabled",
  "position-picker": "positionPickerEnabled",
  // Ad-hider: the site-wide ad-hider content script gates on this key the same
  // way, injecting/removing its CSS block live.
  "hide-ads": "hideAdsEnabled",
};

/**
 * data-setting seg-radio → a typed enum key. The value is validated here, and
 * again in saveSettings at the storage choke-point, so a string outside the
 * known set can never reach the settings.
 */
function segSettingPayload(
  setting: string,
  value: string,
): Partial<ExtensionSettings> | null {
  if (
    setting === "default-state" &&
    (value === "sidebar" || value === "chip" || value === "hidden")
  ) {
    return { profileDefaultState: value };
  }
  if (setting === "default-side" && (value === "ct" || value === "t" || value === "both")) {
    return { profileDefaultSide: value };
  }
  return null;
}

// Toggles (.switch). Typed ones are written to ExtensionSettings. An unknown
// toggle, which should not exist, stays purely visual: nothing is persisted
// silently.
document.querySelectorAll<HTMLButtonElement>(".switch").forEach((sw) => {
  const setting = sw.dataset.setting;
  const typedKey = setting ? TYPED_SETTING_KEYS[setting] : undefined;
  if (typedKey) {
    sw.addEventListener("click", () => {
      sw.classList.toggle("is-on");
      void sendMessage({
        kind: "set_settings",
        settings: { [typedKey]: sw.classList.contains("is-on") },
      });
    });
    return;
  }
  sw.addEventListener("click", () => {
    sw.classList.toggle("is-on");
  });
});

// ─── Master switch: visual off-state ───
// In addition to the generic handler above, which already persists
// extensionEnabled: when the switch is off, highlight its row and dim the other
// sections so it is visible that the whole extension is asleep. This listener is
// added AFTER the generic handler, so it sees the already-toggled state.
const masterRow = document.querySelector<HTMLElement>("#master-row");
const masterSwitch = document.querySelector<HTMLButtonElement>("#extension-enabled-toggle");

function syncMasterVisual(): void {
  const on = masterSwitch?.classList.contains("is-on") ?? true;
  masterRow?.classList.toggle("is-off", !on);
  document.body.classList.toggle("pf-ext-off", !on);
}
masterSwitch?.addEventListener("click", syncMasterVisual);

// ─── Auto-accept delay dropdown ───
// Persisted in the typed settings (autoAcceptDelaySeconds); the content script
// picks the change up live through chrome.storage.onChanged. The row is
// inactive while auto-accept itself is off, and the value is still saved.
const delayRow = $<HTMLDivElement>("#auto-accept-delay-row");
const delaySelect = $<HTMLSelectElement>("#auto-accept-delay");
const autoAcceptSwitch = document.querySelector<HTMLButtonElement>(
  '.switch[data-setting="auto-accept-match"]',
);

function delayLabel(seconds: number): string {
  return seconds <= 0 ? t("options.delay.now") : t("options.delay.sec", { n: seconds });
}

// The option list comes from the shared range constants, a single source of
// truth with the normalisation in background/settings.ts, with localised labels.
// Rebuilt on a language change, preserving the selected value.
function rebuildDelayOptions(): void {
  const prev = delaySelect.value || String(AUTO_ACCEPT_DELAY_DEFAULT_SECONDS);
  const opts: HTMLOptionElement[] = [];
  for (let s = AUTO_ACCEPT_DELAY_MIN_SECONDS; s <= AUTO_ACCEPT_DELAY_MAX_SECONDS; s += 1) {
    const opt = document.createElement("option");
    opt.value = String(s);
    opt.textContent = delayLabel(s);
    opts.push(opt);
  }
  delaySelect.replaceChildren(...opts);
  delaySelect.value = prev;
}

// Build the initial list up front (localised in load() once settings land).
rebuildDelayOptions();

function syncDelayEnabled(): void {
  const on = autoAcceptSwitch?.classList.contains("is-on") ?? true;
  delayRow.classList.toggle("is-disabled", !on);
  delaySelect.disabled = !on;
  if (on) delaySelect.removeAttribute("aria-disabled");
  else delaySelect.setAttribute("aria-disabled", "true");
}

delaySelect.addEventListener("change", () => {
  void sendMessage({
    kind: "set_settings",
    settings: { autoAcceptDelaySeconds: Number(delaySelect.value) },
  });
});
// Registered AFTER the generic .switch handler, like the master switch above,
// so it sees the already-toggled state.
autoAcceptSwitch?.addEventListener("click", syncDelayEnabled);

// ─── Position picker: per-map messages ───
// One "map name plus field" row per map in the pool, persisted as
// ExtensionSettings.positionMapMessages when the field is left rather than on
// every keystroke; the background normalises them (canonical keys, trimming,
// length cap, no empties). The block is inactive while the picker itself is off,
// and the values are still saved.
const positionMessagesRow = $<HTMLDivElement>("#position-messages-row");
const mapMessagesList = $<HTMLDivElement>("#map-messages-list");
const positionPickerSwitch = document.querySelector<HTMLButtonElement>(
  '.switch[data-setting="position-picker"]',
);

const mapMessageInputs = new Map<string, HTMLInputElement>();
const mapThumbs = new Map<string, HTMLElement>();
const mapCards = new Map<string, HTMLElement>();
for (const m of PICKER_MAPS) {
  // A card per map with its votable cover art, as on FACEIT's veto screen: art
  // on top, the name over the art, and the message field below.
  //
  // A map with NO art gets no card (the is-artless class hides it): FACEIT
  // serves covers only for the maps in its current pool, and an empty tile would
  // read as broken. The field still exists and keeps its message, so when the
  // map returns to the pool a room brings its cover with it (applyMapArt) and
  // the card reappears on its own, with the saved text intact.
  const card = document.createElement("div");
  card.className = "map-card";
  const thumb = document.createElement("div");
  thumb.className = "map-thumb";
  if (m.image) {
    thumb.style.backgroundImage = `url("${m.image}")`;
    thumb.classList.add("has-art");
  } else {
    card.classList.add("is-artless");
  }
  const name = document.createElement("span");
  name.className = "map-name";
  name.textContent = m.label;
  thumb.appendChild(name);
  mapThumbs.set(m.className, thumb);
  mapCards.set(m.className, card);
  const input = document.createElement("input");
  input.type = "text";
  input.className = "setting-input map-msg";
  input.maxLength = PICKER_MESSAGE_MAX;
  input.spellcheck = false;
  input.setAttribute("data-map", m.className);
  input.setAttribute("aria-label", m.label);
  input.placeholder = t("options.match.pickerMsgPlaceholder");
  card.append(thumb, input);
  mapMessagesList.appendChild(card);
  mapMessageInputs.set(m.className, input);
}

/** Fresh covers seen in live rooms take precedence over the bundled ones:
 *  FACEIT occasionally redraws map art, and the room cache is always newer than
 *  the build. Cards hidden for want of bundled art (a map outside FACEIT's
 *  pool) are NOT revealed by the cache: their absence is a product decision,
 *  not a missing image. */
function applyMapArt(art: Record<string, string>): void {
  for (const [className, url] of Object.entries(art)) {
    const card = mapCards.get(className);
    const thumb = mapThumbs.get(className);
    if (!thumb || !card || card.classList.contains("is-artless")) continue;
    thumb.style.backgroundImage = `url("${url}")`;
    thumb.classList.add("has-art");
  }
}
void readMapArt().then(applyMapArt);

function collectMapMessages(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [className, input] of mapMessageInputs) {
    const v = input.value.trim();
    if (v) out[className] = v;
  }
  return out;
}

mapMessagesList.addEventListener("change", () => {
  void sendMessage({
    kind: "set_settings",
    settings: { positionMapMessages: collectMapMessages() },
  });
});

function syncPositionMessagesEnabled(): void {
  const on = positionPickerSwitch?.classList.contains("is-on") ?? true;
  positionMessagesRow.classList.toggle("is-disabled", !on);
  for (const input of mapMessageInputs.values()) input.disabled = !on;
}

positionPickerSwitch?.addEventListener("click", syncPositionMessagesEnabled);

// ─── Match-room extras depend on the scout auto-show ───
// All five features live inside the room UI, which is gated by roomScoutEnabled,
// so with auto-show off their toggles do nothing. That is shown honestly by
// dimming the rows; the values themselves are saved and come back with
// auto-show.
const matchEnabledSwitch = document.querySelector<HTMLButtonElement>(
  '.switch[data-setting="match-enabled"]',
);
const ROOM_EXTRA_SETTINGS = [
  "room-stats",
  "have-we-met",
  "team-elo",
  "auto-copy-ip",
  "region-flag",
  "map-predictor",
  "position-picker",
] as const;

function syncRoomExtrasEnabled(): void {
  const on = matchEnabledSwitch?.classList.contains("is-on") ?? true;
  for (const name of ROOM_EXTRA_SETTINGS) {
    const sw = document.querySelector<HTMLButtonElement>(
      `.switch[data-setting="${name}"]`,
    );
    sw?.closest(".setting-row")?.classList.toggle("is-disabled", !on);
    // `.is-disabled` is only a visual dimming (pointer-events), while `.switch`
    // remains a real <button>: without `disabled`, a dimmed row could still be
    // reached with Tab and toggled with Space.
    if (sw) sw.disabled = !on;
  }
  positionMessagesRow.classList.toggle("is-disabled", !on);
  // Inside an enabled block, the map fields additionally follow the picker's
  // own toggle.
  if (on) syncPositionMessagesEnabled();
  else for (const input of mapMessageInputs.values()) input.disabled = true;
}
matchEnabledSwitch?.addEventListener("click", syncRoomExtrasEnabled);

// Seg-radios (.seg-radio). Typed ones write a validated value to
// ExtensionSettings. An unknown group stays purely visual.
document.querySelectorAll<HTMLDivElement>(".seg-radio").forEach((grp) => {
  const setting = grp.dataset.setting;
  const buttons = grp.querySelectorAll<HTMLButtonElement>("button");
  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      buttons.forEach((b) => b.classList.remove("is-on"));
      btn.classList.add("is-on");
      const value = btn.dataset.value;
      const payload = setting && value ? segSettingPayload(setting, value) : null;
      if (payload) void sendMessage({ kind: "set_settings", settings: payload });
    });
  });
});

/** Select the button with the given value in a seg-radio group (hydration from
 *  the settings). */
function hydrateSegRadio(setting: string, value: string): void {
  const grp = document.querySelector<HTMLDivElement>(`.seg-radio[data-setting="${setting}"]`);
  if (!grp) return;
  const buttons = Array.from(grp.querySelectorAll<HTMLButtonElement>("button"));
  // Applied only if the value exists in the group; otherwise the default markup
  // is left in place.
  if (!buttons.some((b) => b.dataset.value === value)) return;
  buttons.forEach((b) => b.classList.toggle("is-on", b.dataset.value === value));
}

// ─── Status pill helpers ───
function setBackendStatus(state: "ok" | "warn" | "err" | "neutral", text: string): void {
  backendStatus.classList.remove("is-ok", "is-warn", "is-err");
  if (state === "ok") backendStatus.classList.add("is-ok");
  if (state === "warn") backendStatus.classList.add("is-warn");
  if (state === "err") backendStatus.classList.add("is-err");
  backendStatus.innerHTML = `<span class="dot"></span>${text}`;
}

function setSaveStatus(msg: string, kind: "ok" | "err" | "neutral" = "neutral"): void {
  saveStatus.textContent = msg;
  saveStatus.classList.remove("is-ok", "is-err");
  if (kind === "ok") saveStatus.classList.add("is-ok");
  if (kind === "err") saveStatus.classList.add("is-err");
}

// ─── Online chip ───
const onlineChip = document.querySelector<HTMLElement>("#prefire-online");
const onlineCount = document.querySelector<HTMLElement>("#prefire-online-count");

async function refreshOnline(): Promise<void> {
  if (!onlineChip || !onlineCount) return;
  const res = await sendMessage<{ online: number; today: number } | null>({ kind: "get_online" });
  const data = res.ok ? res.data : null;
  if (data) {
    onlineCount.textContent = String(data.online);
    onlineChip.hidden = false;
  } else {
    onlineChip.hidden = true;
  }
}
void refreshOnline();
setInterval(() => void refreshOnline(), ONLINE_POLL_INTERVAL_MS);

// ─── Load + save logic ───
async function load(): Promise<void> {
  const res = await sendMessage<ExtensionSettings>({ kind: "get_settings" });
  if (!res.ok) {
    setBackendStatus("err", "settings failed");
    return;
  }
  // Language BEFORE the first localisation pass: undefined = "auto" (detect from
  // the browser). Populate + select the effective language, then translate.
  setLanguage(resolveLanguage(res.data.language));
  populateLanguageSelect();
  languageSelect.value = getLanguage();
  applyI18n();
  backendInput.value = res.data.backendUrl;
  setPrivacyLink(res.data.backendUrl);
  // Restore the typed toggles from the shared source of truth.
  for (const [dataSetting, key] of Object.entries(TYPED_SETTING_KEYS)) {
    document
      .querySelector<HTMLButtonElement>(`.switch[data-setting="${dataSetting}"]`)
      ?.classList.toggle("is-on", Boolean(res.data[key]));
  }
  syncMasterVisual();
  // ...and the typed seg-radios, from the same place.
  hydrateSegRadio("default-state", res.data.profileDefaultState);
  hydrateSegRadio("default-side", res.data.profileDefaultSide);
  // Position-picker messages: one field per map from positionMapMessages. The
  // placeholder is re-stamped HERE, because when the rows are created at top
  // level the language has not been resolved yet.
  const mapMessages = res.data.positionMapMessages ?? {};
  for (const [className, input] of mapMessageInputs) {
    input.value = mapMessages[className] ?? "";
    input.placeholder = t("options.match.pickerMsgPlaceholder");
  }
  syncPositionMessagesEnabled();
  syncRoomExtrasEnabled();
  // Delay dropdown: the value from the typed settings, with its enabled state
  // following the auto-accept toggle hydrated above.
  delaySelect.value = String(res.data.autoAcceptDelaySeconds);
  syncDelayEnabled();

  void sendMessage({ kind: "track", name: "settings_opened" });
  // Pinging the backend is only meaningful while the status pill is visible.
  if (IS_DEV_INSTALL) await ping(false);
}

async function ping(verbose = true): Promise<void> {
  if (verbose) setBackendStatus("neutral", "pinging…");
  // Probe the URL currently in the field WITHOUT persisting it, saving only
  // happens on the explicit Save action. Empty field → ping the stored URL.
  const candidate = backendInput.value.trim();
  const res = await sendMessage<boolean>(
    candidate ? { kind: "ping_backend", backendUrl: candidate } : { kind: "ping_backend" },
  );
  if (!res.ok) {
    setBackendStatus("err", "error");
    return;
  }
  setBackendStatus(res.data ? "ok" : "err", res.data ? "reachable" : "offline");
}

async function save(): Promise<void> {
  setSaveStatus("saving…");
  // Do not overwrite a saved backendUrl with an empty field: it is only sent
  // when the field actually contains something.
  const backendUrl = backendInput.value.trim();
  const settings: Partial<ExtensionSettings> = {};
  let backendRejected = false;
  if (backendUrl) {
    // Reject anything that isn't a valid http(s) URL before it reaches storage;
    // only ever fetch from a normalized origin+path. A bad URL is skipped (not
    // persisted).
    const normalized = normalizeBackendUrl(backendUrl);
    if (normalized) {
      backendInput.value = normalized;
      settings.backendUrl = normalized;
    } else {
      backendRejected = true;
    }
  }
  const res = await sendMessage<ExtensionSettings>({
    kind: "set_settings",
    settings,
  });
  if (res.ok) {
    setPrivacyLink(res.data.backendUrl);
    if (backendRejected) {
      setSaveStatus("Backend URL ignored, use http:// or https://", "err");
    } else {
      setSaveStatus("Saved.", "ok");
      setTimeout(() => setSaveStatus(""), 2400);
    }
    await ping(false);
  } else {
    setSaveStatus(`Save failed: ${res.error}`, "err");
  }
}

saveBtn.addEventListener("click", save);
pingBtn.addEventListener("click", () => void ping(true));

// Live language sync from other surfaces (e.g. an overlay's changing the
// setting, or a second options view). Guarded: the toolbar-popup/test host may
// not provide storage.onChanged.
chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area !== "local" || !(SETTINGS_STORAGE_KEY in changes)) return;
  const blob = changes[SETTINGS_STORAGE_KEY].newValue as { language?: unknown } | undefined;
  const next = resolveLanguage(blob?.language);
  if (next === getLanguage()) return;
  setLanguage(next);
  languageSelect.value = next;
  applyI18n();
});

void load();

// ─── Embedded settings drawer: report content height to the host ───
// When this page is framed inside the in-page settings drawer
// (window.parent !== window), tell the drawer how tall our content is so it can
// size itself to fit instead of standing full-height. No-op in the standalone
// options tab, and in the toolbar popup (`#popup`), which frames us at a fixed
// size and wants the normal full-height layout, not the hug-content one.
if (window.parent !== window && window.location.hash !== "#popup") {
  document.documentElement.classList.add("pf-embedded");
  const postHeight = (): void => {
    const shell = document.querySelector<HTMLElement>(".opt-shell");
    const height = shell ? shell.offsetHeight : document.documentElement.scrollHeight;
    window.parent.postMessage(
      { type: "prefire-options-height", height: Math.ceil(height) },
      "*",
    );
  };
  const shell = document.querySelector(".opt-shell");
  if (shell && "ResizeObserver" in window) {
    new ResizeObserver(() => postHeight()).observe(shell);
  }
  for (const item of railItems) {
    item.addEventListener("click", () => requestAnimationFrame(postHeight));
  }
  window.addEventListener("load", postHeight);
  postHeight();
}

import type { ExtensionSettings } from "../shared/messaging";
import { sendMessage } from "../shared/messaging";
import {
  AUTO_ACCEPT_DELAY_DEFAULT_SECONDS,
  AUTO_ACCEPT_DELAY_MAX_SECONDS,
  AUTO_ACCEPT_DELAY_MIN_SECONDS,
  SETTINGS_STORAGE_KEY,
  STEAM_COMMUNITY_PERMISSION,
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
import { MAP_MESSAGE_PORT, PICKER_MAPS, PICKER_MESSAGE_MAX } from "../shared/picker-maps";
import { setupAppearance } from "./appearance";

function requiredElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

const languageSelect = requiredElement<HTMLSelectElement>("#language-select");
const versionNote = document.querySelector<HTMLElement>("#version-note");

function applyI18n(): void {
  document.title = t("options.pageTitle") + " · PUBLIC";
  document.documentElement.lang = getLanguage();
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n as MessageKey);
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-html]").forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml as MessageKey);
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-attr]").forEach((el) => {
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
  rebuildDelayOptions();
  for (const input of mapMessageInputs.values()) {
    input.placeholder = t("options.match.pickerMsgPlaceholder");
  }
}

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

languageSelect.addEventListener("change", () => {
  const code = languageSelect.value;
  if (!isLanguageCode(code)) return;
  setLanguage(code);
  applyI18n();
  void updateSettings({ language: code });
});

const railItems = document.querySelectorAll<HTMLButtonElement>(".opt-rail-item");
const sections = document.querySelectorAll<HTMLElement>(".opt-section");
setupAppearance();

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

type ToggleKey = {
  [Key in keyof ExtensionSettings]-?: ExtensionSettings[Key] extends boolean ? Key : never;
}[keyof ExtensionSettings];

const SWITCH_SETTINGS: Record<string, ToggleKey> = {
  "extension-enabled": "extensionEnabled",
  "auto-accept-match": "autoAcceptMatch",
  "profile-enabled": "profileOverlayEnabled",
  "match-enabled": "roomScoutEnabled",
  "room-stats": "roomStatsEnabled",
  "have-we-met": "haveWeMetEnabled",
  "team-elo": "teamEloEnabled",
  "auto-copy-ip": "autoCopyIpEnabled",
  "season-peak": "seasonPeakEnabled",
  "region-flag": "regionFlagEnabled",
  "recent-form": "recentFormEnabled",
  "account-age": "accountAgeEnabled",
  "steam-hours": "steamHoursEnabled",
  "map-predictor": "mapPredictorEnabled",
  "server-ping": "serverPingEnabled",
  "position-picker": "positionPickerEnabled",
  "hide-ads": "hideAdsEnabled",
  "classic-levels": "classicLevelsEnabled",
  "notification-match-link": "notificationMatchLinkEnabled",
};

function profilePreference(setting: string, value: string): Partial<ExtensionSettings> | null {
  if (setting === "default-state" && (value === "sidebar" || value === "chip" || value === "hidden")) {
    return { profileDefaultState: value };
  }
  if (setting === "default-side" && (value === "ct" || value === "t" || value === "both")) {
    return { profileDefaultSide: value };
  }
  return null;
}

document.querySelectorAll<HTMLButtonElement>(".switch").forEach((toggle) => {
  const setting = toggle.dataset.setting;
  // The Steam widget has a separate handler because enabling it may require a permission prompt.
  if (setting === "steam-widget") return;
  const settingKey = setting ? SWITCH_SETTINGS[setting] : undefined;
  if (!settingKey) return;
  toggle.setAttribute("role", "switch");
  toggle.addEventListener("click", () => {
    const on = toggle.classList.toggle("is-on");
    toggle.setAttribute("aria-checked", String(on));
    void updateSettings({ [settingKey]: on });
  });
});

const masterRow = document.querySelector<HTMLElement>("#master-row");
const masterSwitch = document.querySelector<HTMLButtonElement>("#extension-enabled-toggle");

function syncMasterVisual(): void {
  const on = masterSwitch?.classList.contains("is-on") ?? true;
  masterRow?.classList.toggle("is-off", !on);
  document.body.classList.toggle("pf-ext-off", !on);
}

masterSwitch?.addEventListener("click", syncMasterVisual);

const delayRow = requiredElement<HTMLDivElement>("#auto-accept-delay-row");
const delaySelect = requiredElement<HTMLSelectElement>("#auto-accept-delay");
const autoAcceptSwitch = document.querySelector<HTMLButtonElement>(
  '.switch[data-setting="auto-accept-match"]',
);

function delayLabel(seconds: number): string {
  return seconds <= 0 ? t("options.delay.now") : t("options.delay.sec", { n: seconds });
}

function rebuildDelayOptions(): void {
  const previousValue = delaySelect.value || String(AUTO_ACCEPT_DELAY_DEFAULT_SECONDS);
  const opts: HTMLOptionElement[] = [];
  for (let s = AUTO_ACCEPT_DELAY_MIN_SECONDS; s <= AUTO_ACCEPT_DELAY_MAX_SECONDS; s += 1) {
    const opt = document.createElement("option");
    opt.value = String(s);
    opt.textContent = delayLabel(s);
    opts.push(opt);
  }
  delaySelect.replaceChildren(...opts);
  delaySelect.value = previousValue;
}

rebuildDelayOptions();

function syncDelayEnabled(): void {
  const on = autoAcceptSwitch?.classList.contains("is-on") ?? true;
  delayRow.classList.toggle("is-disabled", !on);
  delaySelect.disabled = !on;
  if (on) delaySelect.removeAttribute("aria-disabled");
  else delaySelect.setAttribute("aria-disabled", "true");
}

delaySelect.addEventListener("change", () => {
  void updateSettings({ autoAcceptDelaySeconds: Number(delaySelect.value) });
});
autoAcceptSwitch?.addEventListener("click", syncDelayEnabled);

const positionMessagesRow = requiredElement<HTMLDivElement>("#position-messages-row");
const mapMessagesList = requiredElement<HTMLDivElement>("#map-messages-list");
const positionPickerSwitch = document.querySelector<HTMLButtonElement>(
  '.switch[data-setting="position-picker"]',
);
const mapMessageInputs = new Map<string, HTMLInputElement>();
for (const map of PICKER_MAPS) {
  const card = document.createElement("div");
  card.className = "map-card";

  const thumb = document.createElement("div");
  thumb.className = "map-thumb";
  if (map.image) {
    thumb.style.backgroundImage = `url("${map.image}")`;
    thumb.classList.add("has-art");
  } else {
    card.classList.add("is-artless");
  }
  const name = document.createElement("span");
  name.className = "map-name";
  name.textContent = map.label;
  thumb.appendChild(name);

  const input = document.createElement("input");
  input.type = "text";
  input.className = "setting-input map-msg";
  input.maxLength = PICKER_MESSAGE_MAX;
  input.spellcheck = false;
  input.setAttribute("data-map", map.className);
  input.setAttribute("aria-label", map.label);
  card.append(thumb, input);
  mapMessagesList.appendChild(card);
  mapMessageInputs.set(map.className, input);
}

let savedMapMessages: Record<string, string> = {};
const mapEdits = new Map<string, { text: string; pending: boolean }>();
let mapPort: chrome.runtime.Port | undefined;

function syncMapMessages(): void {
  for (const [key, input] of mapMessageInputs) {
    // Keep the caret and untrimmed text until focus leaves this field.
    if (input === document.activeElement || mapEdits.get(key)?.pending) continue;
    mapEdits.delete(key);
    const text = savedMapMessages[key] ?? "";
    if (input.value !== text) input.value = text;
  }
}

function connectMapMessages(): chrome.runtime.Port {
  const port = chrome.runtime.connect({ name: MAP_MESSAGE_PORT });
  port.onMessage.addListener((saved: Record<string, string>) => {
    for (const [key, text] of Object.entries(saved)) {
      const edit = mapEdits.get(key);
      if (edit?.text === text) edit.pending = false;
    }
    syncMapMessages();
  });
  port.onDisconnect.addListener(() => {
    mapPort = undefined;
  });
  return port;
}

function editMapMessage(event: Event): void {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  const key = input.dataset.map;
  if (!key || !mapMessageInputs.has(key)) return;
  // A delayed change after a debounce must not replay an old value over a
  // more recent edit from another window.
  if (event.type === "input" || mapEdits.get(key)?.text !== input.value) {
    mapEdits.set(key, { text: input.value, pending: true });
    mapPort ??= connectMapMessages();
    mapPort.postMessage({ [key]: input.value });
  }
  if (event.type === "change") mapPort?.postMessage(null);
}

mapMessagesList.addEventListener("input", editMapMessage);
mapMessagesList.addEventListener("change", editMapMessage);
mapMessagesList.addEventListener("focusout", syncMapMessages);
window.addEventListener("pagehide", () => mapPort?.postMessage(null));

function syncPositionMessagesEnabled(): void {
  const on = positionPickerSwitch?.classList.contains("is-on") ?? true;
  positionMessagesRow.classList.toggle("is-disabled", !on);
  for (const input of mapMessageInputs.values()) input.disabled = !on;
}

positionPickerSwitch?.addEventListener("click", syncPositionMessagesEnabled);

const matchEnabledSwitch = document.querySelector<HTMLButtonElement>(
  '.switch[data-setting="match-enabled"]',
);
const ROOM_EXTRA_SETTINGS = [
  "room-stats",
  "have-we-met",
  "team-elo",
  "auto-copy-ip",
  "region-flag",
  "recent-form",
  "account-age",
  "steam-hours",
  "season-peak",
  "map-predictor",
  "server-ping",
  "position-picker",
] as const;

function syncRoomExtrasEnabled(): void {
  const on = matchEnabledSwitch?.classList.contains("is-on") ?? true;
  for (const name of ROOM_EXTRA_SETTINGS) {
    const toggle = document.querySelector<HTMLButtonElement>(`.switch[data-setting="${name}"]`);
    toggle?.closest(".setting-row")?.classList.toggle("is-disabled", !on);
    if (toggle) toggle.disabled = !on;
  }
  positionMessagesRow.classList.toggle("is-disabled", !on);
  if (on) syncPositionMessagesEnabled();
  else for (const input of mapMessageInputs.values()) input.disabled = true;
}

matchEnabledSwitch?.addEventListener("click", syncRoomExtrasEnabled);

const steamPermissionControl = requiredElement<HTMLDivElement>("#steam-permission-control");
const steamPermissionButton = requiredElement<HTMLButtonElement>("#steam-permission-btn");
const playtimeSwitches = [
  masterSwitch,
  matchEnabledSwitch,
  document.querySelector<HTMLButtonElement>('.switch[data-setting="room-stats"]'),
  document.querySelector<HTMLButtonElement>('.switch[data-setting="steam-hours"]'),
];

const steamPermission = { origins: [STEAM_COMMUNITY_PERMISSION] };
const steamWidget = requiredElement<HTMLButtonElement>("#steam-widget");
const steamDenied = requiredElement<HTMLElement>("#steam-widget-denied");
// Keep the permission control hidden until Chrome confirms whether access is granted.
let steamAccess: boolean | undefined;
let requestingSteamAccess = false;

function showSteamWidget(enabled: boolean): void {
  steamWidget.classList.toggle("is-on", enabled);
  steamWidget.setAttribute("aria-checked", String(enabled));
}

steamWidget.addEventListener("click", async () => {
  const enable = !steamWidget.classList.contains("is-on");
  steamWidget.disabled = true;
  steamDenied.hidden = true;
  steamDenied.dataset.i18n = "options.profile.steamDenied";
  steamDenied.textContent = t("options.profile.steamDenied");
  try {
    if (enable && steamAccess !== true) {
      // Request access while this click still counts as a user gesture.
      steamAccess = await chrome.permissions.request(steamPermission);
      if (!steamAccess) {
        steamDenied.hidden = false;
        return;
      }
    }
    const saved = await sendMessage({
      kind: "set_settings",
      settings: { steamWidgetEnabled: enable },
    });
    if (saved.ok) showSteamWidget(saved.data.steamWidgetEnabled === true);
    else {
      steamDenied.dataset.i18n = "options.appearance.failed";
      steamDenied.textContent = t("options.appearance.failed");
      steamDenied.hidden = false;
    }
  } catch {
    steamDenied.hidden = false;
  } finally {
    steamWidget.disabled = false;
    showSteamPermissionControl();
  }
});

function showSteamPermissionControl(): void {
  const enabled = playtimeSwitches.every((toggle) => toggle?.classList.contains("is-on"));
  steamPermissionControl.hidden = !enabled || steamAccess !== false;
  steamPermissionButton.disabled = steamPermissionControl.hidden || requestingSteamAccess;
}

async function checkSteamAccess(): Promise<void> {
  try {
    steamAccess = await chrome.permissions?.contains(steamPermission);
  } catch {
    steamAccess = undefined;
  }
  showSteamPermissionControl();
}

for (const toggle of playtimeSwitches) toggle?.addEventListener("click", showSteamPermissionControl);
chrome.permissions?.onAdded?.addListener(checkSteamAccess);
chrome.permissions?.onRemoved?.addListener(checkSteamAccess);
steamPermissionButton.addEventListener("click", async () => {
  if (steamPermissionButton.disabled) return;
  requestingSteamAccess = true;
  showSteamPermissionControl();
  try {
    steamAccess = await chrome.permissions.request(steamPermission);
  } catch {
  } finally {
    requestingSteamAccess = false;
    showSteamPermissionControl();
  }
});
document.querySelectorAll<HTMLDivElement>(".seg-radio").forEach((group) => {
  const setting = group.dataset.setting;
  const buttons = group.querySelectorAll<HTMLButtonElement>("button");
  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      buttons.forEach((b) => b.classList.remove("is-on"));
      btn.classList.add("is-on");

      const value = btn.dataset.value;
      const payload = setting && value ? profilePreference(setting, value) : null;
      if (payload) void updateSettings(payload);
    });
  });
});

function selectProfilePreference(setting: string, value: string): void {
  const group = document.querySelector<HTMLDivElement>(`.seg-radio[data-setting="${setting}"]`);
  if (!group) return;
  const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>("button"));
  if (!buttons.some((b) => b.dataset.value === value)) return;
  buttons.forEach((b) => b.classList.toggle("is-on", b.dataset.value === value));
}

let persisted: ExtensionSettings | undefined;

async function updateSettings(settings: Partial<ExtensionSettings>): Promise<void> {
  const result = await sendMessage({ kind: "set_settings", settings });
  // Controls respond to the click immediately. A failed write must restore the saved state.
  if (!result.ok && persisted) applySettings(persisted);
}

function applySettings(settings: ExtensionSettings): void {
  persisted = settings;
  const language = resolveLanguage(settings.language);
  if (!languageSelect.options.length || language !== getLanguage()) {
    setLanguage(language);
    if (!languageSelect.options.length) populateLanguageSelect();
    languageSelect.value = language;
    applyI18n();
  }
  for (const [dataSetting, key] of Object.entries(SWITCH_SETTINGS)) {
    const toggle = document.querySelector<HTMLButtonElement>(`.switch[data-setting="${dataSetting}"]`);
    const on = Boolean(settings[key]);
    toggle?.classList.toggle("is-on", on);
    toggle?.setAttribute("aria-checked", String(on));
  }
  syncMasterVisual();
  showSteamWidget(settings.steamWidgetEnabled === true);
  if (settings.steamWidgetEnabled) steamDenied.hidden = true;
  selectProfilePreference("default-state", settings.profileDefaultState);
  selectProfilePreference("default-side", settings.profileDefaultSide);

  savedMapMessages = settings.positionMapMessages ?? {};
  syncMapMessages();
  syncRoomExtrasEnabled();
  showSteamPermissionControl();
  delaySelect.value = String(settings.autoAcceptDelaySeconds);
  syncDelayEnabled();
}

let settingsRevision = 0;

async function loadSettings(): Promise<void> {
  const revision = ++settingsRevision;
  const response = await sendMessage({ kind: "get_settings" });
  if (revision !== settingsRevision) return;
  if (!response.ok) {
    document.querySelector<HTMLElement>(".opt-main")!.textContent = t("common.loadError");
    return;
  }
  applySettings(response.data);
}

chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area !== "local" || !(SETTINGS_STORAGE_KEY in changes)) return;
  const settings = changes[SETTINGS_STORAGE_KEY].newValue as ExtensionSettings | undefined;
  if (!settings) return void loadSettings();
  settingsRevision++;
  applySettings(settings);
});

void loadSettings().then(() => {
  steamWidget.disabled = false;
  void checkSteamAccess();
});

if (window.parent !== window && window.location.hash !== "#popup") {
  document.documentElement.classList.add("pf-embedded");
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      window.parent.postMessage({ type: "prefire-options-close" }, "https://www.faceit.com");
    }
  });

  const postHeight = (): void => {
    const shell = document.querySelector<HTMLElement>(".opt-shell");
    const height = shell ? shell.offsetHeight : document.documentElement.scrollHeight;
    window.parent.postMessage({ type: "prefire-options-height", height: Math.ceil(height) }, "*");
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

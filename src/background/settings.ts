import {
  AUTO_ACCEPT_DELAY_DEFAULT_SECONDS,
  AUTO_ACCEPT_DELAY_MAX_SECONDS,
  AUTO_ACCEPT_DELAY_MIN_SECONDS,
  DEFAULT_BACKEND_URL,
  SETTINGS_STORAGE_KEY,
} from "../shared/constants";
import { normalizePositionMapMessages } from "../shared/picker-maps";
import type {
  ExtensionSettings,
  ProfileDefaultSide,
  ProfileDefaultState,
} from "../shared/messaging";
import { normalizeBackendUrl } from "../shared/url";
import { isLanguageCode } from "../shared/i18n/registry";

const KEY = SETTINGS_STORAGE_KEY;

// Early installs stored a local development address as their backend URL. Move
// those to the hosted backend exactly once. The flag lives outside the settings
// blob so a developer who deliberately points back at a local server is not
// migrated again on the next service-worker start.
const BACKEND_MIGRATION_KEY = "prefire.backendUrlMigrated.v1";
const LEGACY_BACKEND_URLS = new Set(["http://127.0.0.1:8000", "http://localhost:8000"]);

export async function migrateLegacyBackendUrl(): Promise<void> {
  const flags = await chrome.storage.local.get(BACKEND_MIGRATION_KEY);
  if (flags[BACKEND_MIGRATION_KEY]) return;
  const stored = await chrome.storage.local.get(KEY);
  const raw = (stored[KEY] ?? {}) as Partial<ExtensionSettings>;
  const normalized = raw.backendUrl ? normalizeBackendUrl(raw.backendUrl) : null;
  if (normalized && LEGACY_BACKEND_URLS.has(normalized)) {
    await chrome.storage.local.set({ [KEY]: { ...raw, backendUrl: DEFAULT_BACKEND_URL } });
  }
  await chrome.storage.local.set({ [BACKEND_MIGRATION_KEY]: true });
}

/**
 * Installs that predate the server-side FACEIT proxy hold a user-supplied
 * FACEIT API key in the settings blob. The key is no longer read by anything,
 * actively delete the stored secret instead of letting it linger on disk.
 */
export async function purgeLegacyFaceitApiKey(): Promise<void> {
  const stored = await chrome.storage.local.get(KEY);
  const raw = stored[KEY] as (Partial<ExtensionSettings> & { faceitApiKey?: string }) | undefined;
  if (!raw || raw.faceitApiKey === undefined) return;
  const { faceitApiKey: _dropped, ...rest } = raw;
  await chrome.storage.local.set({ [KEY]: rest });
}

/**
 * The "Send anonymous usage statistics" toggle was removed from the options
 * UI, telemetry now rides the master kill-switch alone. Nothing reads the
 * stored flag anymore; drop it from the blob so it does not linger (same
 * "stale keys must not linger" rule as purgeLegacyFaceitApiKey).
 */
export async function purgeLegacyTelemetryFlag(): Promise<void> {
  const stored = await chrome.storage.local.get(KEY);
  const raw = stored[KEY] as
    | (Partial<ExtensionSettings> & { telemetryEnabled?: boolean })
    | undefined;
  if (!raw || raw.telemetryEnabled === undefined) return;
  const { telemetryEnabled: _dropped, ...rest } = raw;
  await chrome.storage.local.set({ [KEY]: rest });
}

/**
 * Options builds before the typed profile/room settings persisted the
 * "Player profile" controls into an options-page-only bag
 * (`prefire_ui_settings_v1`) that no runtime code ever read, the cause of the
 * "toggle off but the overlay still mounts" bug. Move the user's stored
 * choices into the typed blob exactly once, drop everything unknown (incl. the
 * removed low-conf-warn toggle), then delete the bag, same "stale keys must
 * not linger" rule as purgeLegacyFaceitApiKey. Idempotent by construction:
 * once the bag is gone this is a no-op.
 */
const LEGACY_UI_SETTINGS_KEY = "prefire_ui_settings_v1";

export async function migrateLegacyUiSettings(): Promise<void> {
  const stored = await chrome.storage.local.get(LEGACY_UI_SETTINGS_KEY);
  const bag = stored[LEGACY_UI_SETTINGS_KEY];
  if (bag === undefined) return;
  if (bag && typeof bag === "object") {
    const b = bag as Record<string, unknown>;
    const partial: Partial<ExtensionSettings> = {};
    if (typeof b["profile-enabled"] === "boolean") {
      partial.profileOverlayEnabled = b["profile-enabled"];
    }
    if (isProfileDefaultState(b["default-state"])) {
      partial.profileDefaultState = b["default-state"];
    }
    if (isProfileDefaultSide(b["default-side"])) {
      partial.profileDefaultSide = b["default-side"];
    }
    if (Object.keys(partial).length > 0) await saveSettings(partial);
  }
  await chrome.storage.local.remove(LEGACY_UI_SETTINGS_KEY);
}

/**
 * Startup entry point for the legacy-settings migrations. All migrations
 * read-modify-write the same settings blob, so they must never run
 * concurrently: a racing pair can re-persist the purged FACEIT key (migrate
 * writes back the stale blob it read before purge's delete landed) or clobber
 * the backend-URL migration while its done-flag still gets set. Run them
 * strictly in sequence, migrate first, purge last, so the purge write is
 * final and the blob can never leave startup still holding the secret; each
 * step is isolated so a failure in one never skips the other.
 */
export async function runLegacySettingsMigrations(): Promise<void> {
  try {
    await migrateLegacyBackendUrl();
  } catch (e) {
    console.warn("[prefire] legacy backend URL migration failed:", e);
  }
  try {
    await migrateLegacyUiSettings();
  } catch (e) {
    console.warn("[prefire] legacy ui-settings migration failed:", e);
  }
  try {
    await purgeLegacyFaceitApiKey();
  } catch (e) {
    console.warn("[prefire] legacy FACEIT key purge failed:", e);
  }
  try {
    await purgeLegacyTelemetryFlag();
  } catch (e) {
    console.warn("[prefire] legacy telemetry flag purge failed:", e);
  }
}

/**
 * Clamp the auto-accept delay to whole seconds within [MIN, MAX]. Non-numeric
 * garbage (or a blob predating the setting) falls back to the default, which
 * equals the historical fixed grace window, so old installs keep their exact
 * behaviour.
 */
function normalizeAutoAcceptDelaySeconds(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return AUTO_ACCEPT_DELAY_DEFAULT_SECONDS;
  }
  return Math.min(
    AUTO_ACCEPT_DELAY_MAX_SECONDS,
    Math.max(AUTO_ACCEPT_DELAY_MIN_SECONDS, Math.round(raw)),
  );
}

// Enum settings: anything that isn't a known literal (garbage, a blob written
// by a newer build, a pre-setting blob) falls back to the default, which
// matches the pre-setting behaviour, so old installs see no change.
function isProfileDefaultState(raw: unknown): raw is ProfileDefaultState {
  return raw === "sidebar" || raw === "chip" || raw === "hidden";
}

function isProfileDefaultSide(raw: unknown): raw is ProfileDefaultSide {
  return raw === "ct" || raw === "t" || raw === "both";
}

function normalizeProfileDefaultState(raw: unknown): ProfileDefaultState {
  return isProfileDefaultState(raw) ? raw : "sidebar";
}

function normalizeProfileDefaultSide(raw: unknown): ProfileDefaultSide {
  return isProfileDefaultSide(raw) ? raw : "both";
}

// Per-map picker messages are normalised through the shared
// normalizePositionMapMessages helper (shared/picker-maps): map keys are
// canonicalised, values trimmed and length-capped, empties dropped. The same
// storage choke-point every other setting goes through.

export async function loadSettings(): Promise<ExtensionSettings> {
  const stored = await chrome.storage.local.get(KEY);
  const raw = (stored[KEY] ?? {}) as Partial<ExtensionSettings>;
  return {
    extensionEnabled: raw.extensionEnabled ?? true,
    backendUrl: raw.backendUrl ?? DEFAULT_BACKEND_URL,
    autoAcceptMatch: raw.autoAcceptMatch ?? true,
    autoAcceptDelaySeconds: normalizeAutoAcceptDelaySeconds(raw.autoAcceptDelaySeconds),
    profileOverlayEnabled: raw.profileOverlayEnabled ?? true,
    profileDefaultState: normalizeProfileDefaultState(raw.profileDefaultState),
    profileDefaultSide: normalizeProfileDefaultSide(raw.profileDefaultSide),
    roomScoutEnabled: raw.roomScoutEnabled ?? true,
    hideAdsEnabled: raw.hideAdsEnabled ?? true,
    roomStatsEnabled: raw.roomStatsEnabled ?? true,
    haveWeMetEnabled: raw.haveWeMetEnabled ?? true,
    teamEloEnabled: raw.teamEloEnabled ?? true,
    autoCopyIpEnabled: raw.autoCopyIpEnabled ?? true,
    regionFlagEnabled: raw.regionFlagEnabled ?? true,
    mapPredictorEnabled: raw.mapPredictorEnabled ?? true,
    positionPickerEnabled: raw.positionPickerEnabled ?? true,
    positionMapMessages: normalizePositionMapMessages(raw.positionMapMessages),
    // Left possibly-undefined on purpose: undefined = "auto" (detect from the
    // browser on every load). A stored valid code overrides auto-detection.
    language: isLanguageCode(raw.language) ? raw.language : undefined,
  };
}

export async function saveSettings(
  partial: Partial<ExtensionSettings>,
): Promise<ExtensionSettings> {
  const current = await loadSettings();
  const sanitized: Partial<ExtensionSettings> = { ...partial };
  // Defence in depth: never persist a non-http(s) backend URL, regardless of
  // the caller. The options UI validates too, but this is the single storage
  // choke-point so the guarantee must not depend on the UI path alone.
  if (sanitized.backendUrl !== undefined) {
    const normalized = normalizeBackendUrl(sanitized.backendUrl);
    if (normalized) {
      sanitized.backendUrl = normalized;
    } else {
      delete sanitized.backendUrl;
    }
  }
  // Same choke-point rule for the delay: whatever the caller sends, only a
  // clamped whole-seconds value ever reaches storage.
  if (sanitized.autoAcceptDelaySeconds !== undefined) {
    sanitized.autoAcceptDelaySeconds = normalizeAutoAcceptDelaySeconds(
      sanitized.autoAcceptDelaySeconds,
    );
  }
  // …and for the enum settings: only known literals ever reach storage.
  if (sanitized.profileDefaultState !== undefined) {
    sanitized.profileDefaultState = normalizeProfileDefaultState(sanitized.profileDefaultState);
  }
  if (sanitized.profileDefaultSide !== undefined) {
    sanitized.profileDefaultSide = normalizeProfileDefaultSide(sanitized.profileDefaultSide);
  }
  // Same storage choke-point for the language: only a valid registry code ever
  // reaches storage; an unknown/garbage value is dropped (stays "auto").
  if (sanitized.language !== undefined && !isLanguageCode(sanitized.language)) {
    delete sanitized.language;
  }
  if (sanitized.positionMapMessages !== undefined) {
    sanitized.positionMapMessages = normalizePositionMapMessages(
      sanitized.positionMapMessages,
    );
  }
  const next: ExtensionSettings = { ...current, ...sanitized };
  await chrome.storage.local.set({ [KEY]: next });
  return next;
}

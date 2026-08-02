import {
  parseNicknameFromUrl,
  ProfileNavigationWatcher,
} from "./profile-detector";
import { mountProfileOverlay } from "./profile-overlay";
import { mountProfileChip, type ProfileChip } from "./profile-chip";
import { gateContentScript, type EnabledGate, type EnabledGateHooks } from "../shared/enabled-gate";
import { gateLanguage } from "../shared/language-gate";
import { SETTINGS_STORAGE_KEY } from "../../shared/constants";
import type { ProfileDefaultState } from "../../shared/messaging";
import type { OverlayShell } from "../shared/overlay-shell";

let currentShell: OverlayShell | null = null;
let currentChip: ProfileChip | null = null;
let mountToken = 0;
let currentNickname: string | null = null;
let openDebounce: ReturnType<typeof setTimeout> | null = null;

/**
 * «Default state» (options → profileDefaultState): how the overlay presents
 * itself when a profile page opens, full sidebar, mini-chip, or nothing.
 * Read straight from chrome.storage.local at mount time (like the enabled
 * gate) so a disabled presentation never wakes the service worker; a missing/
 * unreadable blob falls back to the default (sidebar).
 */
async function readDefaultState(): Promise<ProfileDefaultState> {
  try {
    const got = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    const blob = got?.[SETTINGS_STORAGE_KEY];
    const v =
      blob && typeof blob === "object"
        ? (blob as { profileDefaultState?: unknown }).profileDefaultState
        : undefined;
    return v === "chip" || v === "hidden" || v === "sidebar" ? v : "sidebar";
  } catch {
    return "sidebar";
  }
}

function destroyChip(): void {
  if (currentChip) {
    currentChip.destroy();
    currentChip = null;
  }
}

function openPanel(nickname: string): void {
  destroyChip();
  if (currentShell) {
    currentShell.destroy();
    currentShell = null;
  }
  const myToken = ++mountToken;
  void mountProfileOverlay(nickname, { onClose: collapsePanel }).then((shell) => {
    if (myToken !== mountToken) {
      shell.destroy();
      return;
    }
    currentShell = shell;
  });
}

function openChip(nickname: string): void {
  closePanel();
  destroyChip();
  currentChip = mountProfileChip(nickname, {
    onExpand: () => openPanel(nickname),
  });
}

function closePanel(): void {
  if (currentShell) {
    currentShell.destroy();
    currentShell = null;
  }
  mountToken++; // invalidate any in-flight mount
}

/**
 * The user closed the expanded panel. In mini-chip mode the panel collapses
 * back into the chip rather than disappearing, because otherwise the only way
 * to bring Prefire back on this page would be a reload. Other modes keep the
 * previous behaviour: closing removes everything until the next navigation.
 */
function collapsePanel(): void {
  closePanel();
  const nickname = currentNickname;
  const myToken = mountToken;
  if (!nickname) return;
  void readDefaultState().then((mode) => {
    if (mode !== "chip") return;
    // While the settings were being read the page may have navigated, another
    // panel may have opened, or the feature may have been switched off
    // (stop() → onNickname(null)). In any of those cases the chip is not
    // restored.
    if (myToken !== mountToken || currentNickname !== nickname) return;
    openChip(nickname);
  });
}

function onNickname(nickname: string | null): void {
  currentNickname = nickname;
  destroyChip();
  if (currentShell) {
    currentShell.destroy();
    currentShell = null;
  }
  if (openDebounce !== null) {
    clearTimeout(openDebounce);
    openDebounce = null;
  }
  mountToken++; // invalidate any in-flight mount from a previous nickname
  if (!nickname) {
    return;
  }
  // Auto-open the panel on a player profile.
  // Debounced: quick profile-to-profile navigation collapses into one mount, so
  // only the last nickname is mounted instead of spawning pipelines that flash
  // someone else's panel.
  openDebounce = setTimeout(() => {
    openDebounce = null;
    if (currentNickname !== nickname) return;
    void readDefaultState().then((mode) => {
      // Re-check: a navigation or a live disable may have landed while the
      // settings read was in flight, the stale open must not fire then.
      if (currentNickname !== nickname) return;
      if (mode === "hidden") return; // «Default state: Hidden», nothing mounts
      if (mode === "chip") openChip(nickname);
      else openPanel(nickname);
    });
  }, 120);
}

const watcher = new ProfileNavigationWatcher(onNickname);

// Master kill-switch + the «Enable overlay on player profiles» feature toggle
// (profileOverlayEnabled): mount only after both are read; on a live OFF the
// overlay/chip is destroyed and the navigation watcher stopped, on a live ON
// we boot exactly like on page load. No reload needed either way.
const hooks: EnabledGateHooks = {
  start(): void {
    // On document_idle the URL is already settled, but call once explicitly so
    // the watcher's first MutationObserver event isn't required to mount.
    // (Also covers re-enable: the watcher's last-seen nickname survives stop(),
    // so its initial check() alone would not re-fire for the same page.)
    const initialNickname = parseNicknameFromUrl(window.location.href);
    if (initialNickname) {
      onNickname(initialNickname);
    }
    watcher.start();
  },
  stop(): void {
    watcher.stop();
    onNickname(null); // destroy overlay + chip, cancel the debounce + in-flight mounts
  },
};

let gate: EnabledGate | null = null;

// Language read first (FIFO before the enabled gate's read) so setLanguage()
// lands before the first mount; a live language change re-mounts the overlay in
// the new language via the entry point's own teardown+mount hooks.
gateLanguage(() => {
  if (gate?.isRunning()) {
    hooks.stop();
    hooks.start();
  }
});

gate = gateContentScript(hooks, { featureKey: "profileOverlayEnabled" });

// Allow popup to ask us to (re-)open the overlay on this page.
chrome.runtime.onMessage.addListener((req, _sender, sendResponse) => {
  if (req?.kind === "remount_overlay") {
    const nickname = gate?.isRunning() ? parseNicknameFromUrl(window.location.href) : null;
    if (nickname) {
      currentNickname = nickname;
      // Explicit user intent → always the full sidebar, whatever the default
      // presentation is.
      openPanel(nickname);
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false, error: "not a player profile URL" });
    }
    return true;
  }
  return undefined;
});

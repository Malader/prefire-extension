import { parseNicknameFromUrl, ProfileNavigationWatcher } from "./profile-detector";
import { mountProfileOverlay } from "./profile-overlay";
import { mountProfileChip, type ProfileChip } from "./profile-chip";
import { gateContentScript, type EnabledGate, type EnabledGateHooks } from "../shared/enabled-gate";
import { gateLanguage } from "../shared/language-gate";
import { SETTINGS_STORAGE_KEY } from "../../shared/constants";
import type { ProfileDefaultState } from "../../shared/messaging";
import type { OverlayShell } from "../shared/overlay-shell";

let currentShell: OverlayShell | null = null;
let currentChip: ProfileChip | null = null;
// Navigating away or closing the panel invalidates a pending mount.
let mountToken = 0;
let currentNickname: string | null = null;
let openDebounce: ReturnType<typeof setTimeout> | null = null;

async function readDefaultState(): Promise<ProfileDefaultState> {
  try {
    const got = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    const settings = got[SETTINGS_STORAGE_KEY] as { profileDefaultState?: unknown } | undefined;
    const mode = settings?.profileDefaultState;
    return mode === "chip" || mode === "hidden" ? mode : "sidebar";
  } catch {
    return "sidebar";
  }
}

function destroyChip(): void {
  currentChip?.destroy();
  currentChip = null;
}

function openPanel(nickname: string): void {
  destroyChip();
  closePanel();
  const token = mountToken;
  void mountProfileOverlay(nickname, { onClose: collapsePanel }).then((shell) => {
    if (token !== mountToken) {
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
  currentShell?.destroy();
  currentShell = null;
  mountToken++;
}

function collapsePanel(): void {
  closePanel();

  const nickname = currentNickname;
  const token = mountToken;
  if (!nickname) return;
  void readDefaultState().then((mode) => {
    if (mode !== "chip") return;
    if (token !== mountToken || currentNickname !== nickname) return;
    openChip(nickname);
  });
}

function onNickname(nickname: string | null): void {
  currentNickname = nickname;
  destroyChip();
  closePanel();
  if (openDebounce !== null) {
    clearTimeout(openDebounce);
    openDebounce = null;
  }
  if (!nickname) {
    return;
  }
  openDebounce = setTimeout(() => {
    openDebounce = null;
    if (currentNickname !== nickname) return;
    void readDefaultState().then((mode) => {
      if (currentNickname !== nickname) return;
      if (mode === "hidden") return;
      if (mode === "chip") openChip(nickname);
      else openPanel(nickname);
    });
  }, 120);
}

const watcher = new ProfileNavigationWatcher(onNickname);
const hooks: EnabledGateHooks = {
  start(): void {
    // Re-enabling the overlay on the same route produces no navigation event.
    const initialNickname = parseNicknameFromUrl(window.location.href);
    if (initialNickname) {
      onNickname(initialNickname);
    }
    watcher.start();
  },
  stop(): void {
    watcher.stop();
    onNickname(null);
  },
};

let gate: EnabledGate | null = null;
gateLanguage(() => {
  if (gate?.isRunning()) {
    hooks.stop();
    hooks.start();
  }
});
gate = gateContentScript(hooks, { featureKey: "profileOverlayEnabled" });
chrome.runtime.onMessage.addListener((req, _sender, sendResponse) => {
  if (req?.kind === "remount_overlay") {
    const nickname = gate?.isRunning() ? parseNicknameFromUrl(window.location.href) : null;
    if (nickname) {
      currentNickname = nickname;
      openPanel(nickname);
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false, error: "not a player profile URL" });
    }
    return true;
  }
  return undefined;
});

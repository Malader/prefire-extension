import { t } from "../../shared/i18n";

// Both panels load the same bundled demo. The frame receives no player or match identifiers.
export function createReplayFrame(): HTMLIFrameElement {
  const frame = document.createElement("iframe");
  frame.title = t("replay.tacticalMap") + " · DEMO";
  frame.referrerPolicy = "no-referrer";
  frame.src = chrome.runtime.getURL("src/replay/index.html");
  return frame;
}

const REPLAY_FOLD_STORAGE_KEY = "prefire.replayFold";

function readFoldCollapsed(): boolean {
  try {
    return localStorage.getItem(REPLAY_FOLD_STORAGE_KEY) === "collapsed";
  } catch {
    return false;
  }
}

function writeFoldCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(REPLAY_FOLD_STORAGE_KEY, collapsed ? "collapsed" : "open");
  } catch {}
}

export interface ReplayEmbed {
  el: HTMLElement;
  destroy(): void;
}

export function createReplayEmbed(): ReplayEmbed {
  const el = document.createElement("div");
  el.className = "replay-card";

  const head = document.createElement("div");
  head.className = "replay-head";

  const title = document.createElement("h4");
  title.textContent = `${t("replay.tacticalMap")} · DEMO`;
  head.appendChild(title);

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "replay-toggle";
  toggle.innerHTML =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg>';
  head.appendChild(toggle);

  const body = document.createElement("div");
  body.className = "replay-body";

  const fold = document.createElement("div");
  fold.className = "replay-fold";
  fold.appendChild(body);
  el.append(head, fold);

  function applyFold(collapsed: boolean): void {
    el.classList.toggle("collapsed", collapsed);
    toggle.setAttribute("aria-expanded", String(!collapsed));

    const label = collapsed ? t("replay.expandAria") : t("replay.collapseAria");
    toggle.title = collapsed ? t("replay.expand") : t("replay.collapse");
    toggle.setAttribute("aria-label", label);
    fold.inert = collapsed;
    // Keep an existing frame alive so reopening the card preserves the playback position.
    if (!collapsed && !body.firstElementChild) body.appendChild(createReplayFrame());
  }

  head.addEventListener("click", () => {
    const collapsed = !el.classList.contains("collapsed");
    writeFoldCollapsed(collapsed);
    applyFold(collapsed);
  });
  applyFold(readFoldCollapsed());
  return {
    el,
    destroy(): void {
      el.remove();
    },
  };
}

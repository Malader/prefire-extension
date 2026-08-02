/**
 * Parse the FACEIT profile URL: /{lang}/players/{nickname}[/...].
 * Returns null if the path doesn't match.
 */
export function parseNicknameFromUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (!u.hostname.endsWith("faceit.com")) return null;
    const m = u.pathname.match(/^\/[^/]+\/players\/([^/]+)/i);
    if (!m) return null;
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

export type NicknameChangeListener = (nickname: string | null) => void;

/**
 * Watch SPA navigation on FACEIT and report nickname changes. Listens to
 * popstate (back/forward) and to history.pushState/replaceState (FACEIT's
 * client-side router). Also installs a MutationObserver fallback in case
 * the SPA bypasses the History API for some transitions.
 */
export class ProfileNavigationWatcher {
  private current: string | null = null;
  private readonly listener: NicknameChangeListener;
  private observer: MutationObserver | null = null;
  private rafHandle: number | null = null;
  private readonly origPush: typeof history.pushState;
  private readonly origReplace: typeof history.replaceState;

  constructor(listener: NicknameChangeListener) {
    this.listener = listener;
    this.origPush = history.pushState.bind(history);
    this.origReplace = history.replaceState.bind(history);
  }

  start(): void {
    history.pushState = (...args) => {
      this.origPush(...args);
      this.scheduleCheck();
    };
    history.replaceState = (...args) => {
      this.origReplace(...args);
      this.scheduleCheck();
    };
    window.addEventListener("popstate", this.scheduleCheck);

    this.observer = new MutationObserver(() => this.scheduleCheck());
    this.observer.observe(document.body, { childList: true, subtree: true });

    // Initial fire.
    this.check();
  }

  stop(): void {
    window.removeEventListener("popstate", this.scheduleCheck);
    history.pushState = this.origPush;
    history.replaceState = this.origReplace;
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.rafHandle !== null) {
      cancelAnimationFrame(this.rafHandle);
      this.rafHandle = null;
    }
  }

  private scheduleCheck = (): void => {
    if (this.rafHandle !== null) return;
    this.rafHandle = requestAnimationFrame(() => {
      this.rafHandle = null;
      this.check();
    });
  };

  private check(): void {
    const next = parseNicknameFromUrl(window.location.href);
    if (next !== this.current) {
      this.current = next;
      this.listener(next);
    }
  }
}

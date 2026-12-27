export function parseNicknameFromUrl(url: string): string | null {
  try {
    const page = new URL(url);
    if (!page.hostname.endsWith("faceit.com")) return null;
    const match = page.pathname.match(/^\/[^/]+\/players\/([^/]+)/i);
    if (!match) return null;
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export type NicknameChangeListener = (nickname: string | null) => void;
export class ProfileNavigationWatcher {
  private current: string | null = null;
  private readonly listener: NicknameChangeListener;
  private observer: MutationObserver | null = null;
  private rafHandle: number | null = null;
  private readonly originalPush: typeof history.pushState;
  private readonly originalReplace: typeof history.replaceState;

  constructor(listener: NicknameChangeListener) {
    this.listener = listener;
    this.originalPush = history.pushState.bind(history);
    this.originalReplace = history.replaceState.bind(history);
  }

  start(): void {
    history.pushState = (...args) => {
      this.originalPush(...args);
      this.scheduleCheck();
    };
    history.replaceState = (...args) => {
      this.originalReplace(...args);
      this.scheduleCheck();
    };
    window.addEventListener("popstate", this.scheduleCheck);
    // The page can change routes without a full reload or a popstate event.
    this.observer = new MutationObserver(() => this.scheduleCheck());
    this.observer.observe(document.body, { childList: true, subtree: true });
    this.check();
  }

  stop(): void {
    window.removeEventListener("popstate", this.scheduleCheck);
    history.pushState = this.originalPush;
    history.replaceState = this.originalReplace;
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

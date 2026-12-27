export function parseMatchIdFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.endsWith("faceit.com")) return null;
    const match = parsed.pathname.match(/^\/[^/]+\/cs2\/room\/([^/]+)/i);
    if (!match) return null;
    const id = decodeURIComponent(match[1]).trim();
    return id.length > 0 ? id : null;
  } catch {
    return null;
  }
}

export function parseOverviewMatchIdFromUrl(url: string): string | null {
  const id = parseMatchIdFromUrl(url);
  if (!id) return null;
  try {
    const parsed = new URL(url);
    const subpath = parsed.pathname.match(/^\/[^/]+\/cs2\/room\/[^/]+(\/.*)?$/i)?.[1] ?? "";
    return subpath === "" || subpath === "/" ? id : null;
  } catch {
    return null;
  }
}

export type MatchChangeListener = (matchId: string | null) => void;

// Team ELO stays mounted across room tabs. Player cards belong to the overview only.
export class RoomNavigationWatcher {
  private overviewMatchId: string | null = null;
  private roomMatchId: string | null = null;
  private readonly overviewListener: MatchChangeListener;
  private readonly roomListener: MatchChangeListener | null;
  private observer: MutationObserver | null = null;
  private rafHandle: number | null = null;
  private readonly originalPushState: typeof history.pushState;
  private readonly originalReplaceState: typeof history.replaceState;

  constructor(overviewListener: MatchChangeListener, roomListener?: MatchChangeListener) {
    this.overviewListener = overviewListener;
    this.roomListener = roomListener ?? null;
    this.originalPushState = history.pushState.bind(history);
    this.originalReplaceState = history.replaceState.bind(history);
  }

  start(): void {
    this.overviewMatchId = null;
    this.roomMatchId = null;
    history.pushState = (...args) => {
      this.originalPushState(...args);
      this.scheduleCheck();
    };
    history.replaceState = (...args) => {
      this.originalReplaceState(...args);
      this.scheduleCheck();
    };
    window.addEventListener("popstate", this.scheduleCheck);
    // Page scripts can change the URL outside the content script's JavaScript context.
    this.observer = new MutationObserver(() => this.scheduleCheck());
    this.observer.observe(document.body, { childList: true, subtree: true });
    this.check();
  }

  stop(): void {
    window.removeEventListener("popstate", this.scheduleCheck);
    history.pushState = this.originalPushState;
    history.replaceState = this.originalReplaceState;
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
    if (this.roomListener) {
      const room = parseMatchIdFromUrl(window.location.href);
      if (room !== this.roomMatchId) {
        this.roomMatchId = room;
        this.roomListener(room);
      }
    }
    const next = parseOverviewMatchIdFromUrl(window.location.href);
    if (next !== this.overviewMatchId) {
      this.overviewMatchId = next;
      this.overviewListener(next);
    }
  }
}

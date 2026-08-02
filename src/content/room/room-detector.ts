/**
 * Parse a FACEIT match-room URL: /{lang}/cs2/room/{match-id}[/...].
 * Returns the match id, or null when the path does not match. PERMISSIVE: it
 * also matches sub-pages of a room such as the scoreboard, and is used only for
 * EXPLICIT user actions.
 */
export function parseMatchIdFromUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (!u.hostname.endsWith("faceit.com")) return null;
    const m = u.pathname.match(/^\/[^/]+\/cs2\/room\/([^/]+)/i);
    if (!m) return null;
    const id = decodeURIComponent(m[1]).trim();
    return id.length > 0 ? id : null;
  } catch {
    return null;
  }
}

/**
 * Like parseMatchIdFromUrl, but matches ONLY the room overview screen,
 * /{lang}/cs2/room/{id} with an optional trailing slash. On sub-pages such as
 * the scoreboard it returns null: there is no roster there, and the room UI
 * must neither mount nor survive a navigation away from the overview.
 */
export function parseOverviewMatchIdFromUrl(url: string): string | null {
  const id = parseMatchIdFromUrl(url);
  if (!id) return null;
  try {
    const u = new URL(url);
    const rest = u.pathname.match(/^\/[^/]+\/cs2\/room\/[^/]+(\/.*)?$/i)?.[1] ?? "";
    return rest === "" || rest === "/" ? id : null;
  } catch {
    return null;
  }
}

export type MatchChangeListener = (matchId: string | null) => void;

/**
 * Watch client-side navigation on FACEIT and report match-id changes. Mirrors
 * the profile watcher: hooks history.pushState/replaceState and popstate, with
 * a MutationObserver fallback for router transitions that bypass the History
 * API. Ids are reported only on the room OVERVIEW
 * (parseOverviewMatchIdFromUrl); navigating to a sub-page arrives as null, and
 * the listener removes the room UI.
 *
 * A second, optional listener (`roomListener`) receives the PERMISSIVE room id,
 * which is the same on the overview and on the scoreboard. It exists for the
 * satellites of the room UI that live on every page of a room, such as the
 * average-ELO badges: under the strict id, going from a scoreboard to a
 * player's profile and back is null → null → null, meaning NO events at all,
 * and such a satellite would learn neither that it had left (leaking observers)
 * nor that it had returned (badges never coming back without a reload).
 */
export class RoomNavigationWatcher {
  private current: string | null = null;
  private currentRoom: string | null = null;
  private readonly listener: MatchChangeListener;
  private readonly roomListener: MatchChangeListener | null;
  private observer: MutationObserver | null = null;
  private rafHandle: number | null = null;
  private readonly origPush: typeof history.pushState;
  private readonly origReplace: typeof history.replaceState;

  constructor(listener: MatchChangeListener, roomListener?: MatchChangeListener) {
    this.listener = listener;
    this.roomListener = roomListener ?? null;
    this.origPush = history.pushState.bind(history);
    this.origReplace = history.replaceState.bind(history);
  }

  /**
   * Start watching and report the current page IMMEDIATELY. The baseline is
   * reset, so starting behaves identically on a cold load and when the feature
   * gate is re-opened on the same page. This used to be compensated for with an
   * explicit listener call at the entry point, which mounted the room UI TWICE
   * on a cold room load: two match calls and two roster calls, the latter
   * pulling a scout profile for each of ten players.
   */
  start(): void {
    this.current = null;
    this.currentRoom = null;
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
    // The room listener runs FIRST: satellites such as the average-ELO badges
    // must be brought in line before the room UI starts mounting.
    if (this.roomListener) {
      const room = parseMatchIdFromUrl(window.location.href);
      if (room !== this.currentRoom) {
        this.currentRoom = room;
        this.roomListener(room);
      }
    }
    const next = parseOverviewMatchIdFromUrl(window.location.href);
    if (next !== this.current) {
      this.current = next;
      this.listener(next);
    }
  }
}

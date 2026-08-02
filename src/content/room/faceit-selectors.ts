// Single source of truth for the FACEIT match-room DOM selectors the extension
// binds to. They key off FACEIT's *stable* styled-component class PREFIXES
// (`Nickname__Name`, `ListContentPlayer__…`), only the trailing `sc-<hash>`
// churns between builds, so prefix matching survives the usual redesigns.
//
// Production (room-inline-layer) AND the DOM-contract audit (faceit-audit) both
// import from here, so the audit always checks the EXACT selectors prod relies
// on, they can never silently drift apart.

/** Player profile link. Live roster rows are plain DIVs with no profile `<a>`
 *  (a contract test pins this), so on faceit.com any such link belongs to some
 *  OTHER part of the site: the account menu, search, or chat. The binder
 *  therefore only uses this selector off faceit.com, in tests and on older
 *  page layouts. */
export const PLAYER_LINK_SELECTOR = 'a[href*="/players/"]';

/**
 * FACEIT's own site chrome, where the inline strip is NEVER inserted: the
 * header and navigation (including the signed-in user's own account dropdown,
 * which contains a /players/ link), portal-mounted menus, popovers and dialogs,
 * search, notifications, chat and sidebars. Both binder strategies discard
 * matches found inside these containers, so the strip can only ever land on a
 * roster card.
 */
export const NON_ROSTER_CONTEXT_SELECTOR = [
  "header",
  "nav",
  "aside",
  '[role="menu"]',
  '[role="menubar"]',
  '[role="listbox"]',
  '[role="dialog"]',
  '[aria-modal="true"]',
  '[role="tooltip"]',
  '[role="search"]',
  '[role="banner"]',
  '[role="navigation"]',
  '[class*="Header"]',
  '[class*="Navigation"]',
  '[class*="NavBar"]',
  '[class*="Navbar"]',
  '[class*="Dropdown"]',
  '[class*="DropDown"]',
  '[class*="Popover"]',
  '[class*="Popup"]',
  '[class*="Menu"]',
  '[class*="Modal"]',
  '[class*="Drawer"]',
  '[class*="Tooltip"]',
  '[class*="Sidebar"]',
  '[class*="Search"]',
  '[class*="Notification"]',
  '[class*="Chat"]',
  '[class*="Portal"]',
  "[data-popper-placement]",
].join(", ");

/** The nickname text node inside a roster row. */
export const FACEIT_NICK_SELECTOR = '[class*="Nickname__Name"]';

/** A roster row (player card). Any one of these prefixes identifies the row. */
export const FACEIT_ROW_SELECTOR =
  '[class*="ListContentPlayer__Holder"], [class*="ListContentPlayer__Background"], [class*="StyledListContentPlayer"]';

/** A critical DOM dependency: a named selector + how many we expect to find. */
export interface FaceitSelectorSpec {
  /** Stable id used in audit reports and tests. */
  readonly name: string;
  /** CSS selector run against the room root. */
  readonly selector: string;
  /** Minimum number of matches for the contract to hold. */
  readonly min: number;
  /** What this selector powers, surfaced in the report and docs. */
  readonly description: string;
}

/**
 * The selectors whose breakage silently disables the room overlay (no inline
 * strips, no scout panel). The audit checks each against the live / snapshot
 * DOM; a redesign that drops one fails the contract test by name.
 */
export const FACEIT_ROOM_SELECTORS: readonly FaceitSelectorSpec[] = [
  {
    name: "roster-row",
    selector: FACEIT_ROW_SELECTOR,
    min: 1,
    description: "Roster row (player card) — anchor for the inline strip and scrape.",
  },
  {
    name: "nickname",
    selector: FACEIT_NICK_SELECTOR,
    min: 1,
    description: "Nickname text node — binds a player to their roster row.",
  },
];

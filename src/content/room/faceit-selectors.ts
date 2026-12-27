export const PLAYER_LINK_SELECTOR = 'a[href*="/players/"]';

// The same nickname can appear in the account menu, chat and the roster.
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

export const FACEIT_NICK_SELECTOR = '[class*="Nickname__Name"]';
export const FACEIT_ROW_SELECTOR =
  '[class*="ListContentPlayer__Holder"], [class*="ListContentPlayer__Background"], [class*="StyledListContentPlayer"]';

export const ROOM_SHELL_SELECTOR = '[role="dialog"], [data-base-ui-portal]';

// A room dialog can overlay an older copy of the roster. Ignore dialogs without players.
export function roomRoot(doc: Document = document): ParentNode {
  let lastRoomShell: HTMLElement | null = null;
  for (const shell of Array.from(doc.querySelectorAll<HTMLElement>(ROOM_SHELL_SELECTOR))) {
    if (shell.querySelector(FACEIT_ROW_SELECTOR) === null) continue;
    lastRoomShell = shell;
  }
  return lastRoomShell ?? doc;
}

// Single source of truth for the markers Prefire stamps on the DOM it injects.
//
// Every node the extension adds to a FACEIT page carries one of these markers:
// a `data-prefire-*` attribute on roster-level nodes, or a fixed `id` on a host
// element (launcher button, settings drawer, overlay shell). This makes every
// change the extension makes to a page identifiable and reversible. Consumers
// match on them so the extension's own nodes are never mistaken for FACEIT's
// when reading the page (see roster-scrape.ts).
//
// The canonical prefix is `prefire`. The LEGACY_* markers use an older prefix
// that earlier builds emitted; nothing produces them anymore, and they are kept
// only so a page touched by one of those builds is still recognised. Never add
// a new legacy-prefixed marker.
//
// Authored as plain ESM (.js with a sibling .d.ts) on purpose, so both the
// TypeScript sources and plain Node tooling can import the same literals. Keep
// the names HERE only; never hand-type them elsewhere.

// --- data-* attributes stamped on injected roster-level nodes ---

/** Per-player inline strip injected onto each roster row (room-inline.ts). */
export const INLINE_ATTR = "data-prefire-inline";

/** Per-player last-30 stats block appended at the BOTTOM of each roster card
 *  (room-inline.ts), a separate host so the strip and the stats block can be
 *  (re)mounted independently. */
export const INLINE_STATS_ATTR = "data-prefire-inline-stats";

/** Tactical-replay panel injected into the room (room-replay-panel.ts). */
export const REPLAY_PANEL_ATTR = "data-prefire-replay-panel";

/** Ready-check container the auto-accept watcher marks once it accepts a match
 *  (producer: auto-accept/ready-check.ts, which imports this name). */
export const AUTOACCEPT_ATTR = "data-prefire-autoaccept";

/** Connect-copy toast / fallback textarea (room/connect-copy.ts). */
export const CONNECT_COPY_ATTR = "data-prefire-connect-copy";

/** Position-picker floating panel host (room/position-picker.ts). */
export const POSITION_PICKER_ATTR = "data-prefire-position-picker";

/** Per-faction team-ELO badge hosts (room/team-elo-badge.ts). */
export const TEAM_ELO_ATTR = "data-prefire-team-elo";

/** The region flag before a player's nickname (room/nick-badges.ts). */
export const REGION_FLAG_ATTR = "data-prefire-region-flag";

/** The win/loss streak badge after a player's nickname (room/nick-badges.ts). */
export const STREAK_ATTR = "data-prefire-streak";

/** The map-predictor overlay on veto cards (room/map-predictor.ts). */
export const MAP_PREDICT_ATTR = "data-prefire-map-predict";

/** The "FACEIT is rate-limiting this session" notice (shared/rate-limit-notice.ts). */
export const LIMIT_NOTICE_ATTR = "data-prefire-limit-notice";
export const LIMIT_NOTICE_ID = "prefire-limit-notice";

// Legacy markers older shipped builds emitted; never produced now, kept only so
// sanitizers stay tolerant of captures taken from those builds.
const LEGACY_INLINE_ATTR = "data-cshelp-inline";
const LEGACY_REPLAY_PANEL_ATTR = "data-cshelp-replay-panel";

// --- ids of the host elements the extension mounts ---

/** Rail launcher button (rail-launcher.ts). */
export const LAUNCHER_ID = "prefire-rail-launcher";
/** Injected <style> for the rail launcher (rail-launcher.ts). */
export const LAUNCHER_STYLE_ID = "prefire-rail-style";
/** Settings drawer Shadow-DOM host (settings-panel.ts). */
export const SETTINGS_HOST_ID = "prefire-settings-host";
/** Overlay-shell Shadow-DOM host, fixed to <body> (overlay-shell.ts). */
export const OVERLAY_HOST_ID = "prefire-overlay-host";
/** Profile mini-chip Shadow-DOM host (profile/profile-chip.ts), the collapsed
 *  «Default state: Mini-chip» presentation of the player-page overlay. */
export const PROFILE_CHIP_HOST_ID = "prefire-profile-chip-host";
/** Connect-copy toast host (room/connect-copy.ts). */
export const CONNECT_TOAST_ID = "prefire-connect-toast";
/** Position-picker floating panel host (room/position-picker.ts). */
export const POSITION_PICKER_ID = "prefire-position-picker";

/**
 * CSS selectors for every injected-node data-marker: the current canonical
 * names plus the legacy ones, so a page touched by an older build is still
 * fully recognised.
 */
export const INJECTED_ATTR_SELECTOR_LIST = [
  `[${INLINE_ATTR}]`,
  `[${INLINE_STATS_ATTR}]`,
  `[${REPLAY_PANEL_ATTR}]`,
  `[${AUTOACCEPT_ATTR}]`,
  `[${CONNECT_COPY_ATTR}]`,
  `[${POSITION_PICKER_ATTR}]`,
  `[${TEAM_ELO_ATTR}]`,
  `[${REGION_FLAG_ATTR}]`,
  `[${STREAK_ATTR}]`,
  `[${MAP_PREDICT_ATTR}]`,
  `[${LIMIT_NOTICE_ATTR}]`,
  `[${LEGACY_INLINE_ATTR}]`,
  `[${LEGACY_REPLAY_PANEL_ATTR}]`,
];

/** CSS selectors for the host elements the extension mounts by id. */
export const INJECTED_HOST_ID_SELECTOR_LIST = [
  `#${LAUNCHER_ID}`,
  `#${LAUNCHER_STYLE_ID}`,
  `#${SETTINGS_HOST_ID}`,
  `#${OVERLAY_HOST_ID}`,
  `#${PROFILE_CHIP_HOST_ID}`,
  `#${CONNECT_TOAST_ID}`,
  `#${POSITION_PICKER_ID}`,
  `#${LIMIT_NOTICE_ID}`,
];

/**
 * Every injected-node selector (data-markers + host ids). Sanitizers strip this
 * whole list to reduce a raw FACEIT capture back to FACEIT's own DOM.
 */
export const INJECTED_NODE_SELECTOR_LIST = [
  ...INJECTED_ATTR_SELECTOR_LIST,
  ...INJECTED_HOST_ID_SELECTOR_LIST,
];

import type { MessageKey } from "../keys";
import type { Message } from "../index";

/**
 * English translation. Typed `Record<MessageKey, Message>` so a missing key is
 * a COMPILE error (translation completeness is enforced by the type checker).
 * Written in CS2 / FACEIT scouting voice, nade, entry, retake, peek, hold,
 * clutch, opener, not literal calques of the Russian.
 */
export const en: Record<MessageKey, Message> = {
  // ── common ──
  "common.close": "Close",
  "common.settings": "Settings",
  "common.retry": "Retry",
  "common.loadError": "Load error",
  "common.profileBuilding": "Building profile",

  // ── status pill ──
  "status.idle": "loading",
  "status.loading": "loading…",
  "status.maps": "maps…",
  "status.noConnection": "no connection",
  "status.noData": "no data",
  "status.error": "error",
  "status.building": "building",

  // ── overlay shell ──
  "shell.dockToLeft": "Move panel left",
  "shell.dockToRight": "Move panel right",

  // ── maps / beta gate ──
  "maps.soonTip": "This map is coming later, only Mirage is available in the beta",

  // ── aggression meter ──
  "agg.word.none": "no data",
  "agg.word.calm": "passive",
  "agg.word.mid": "balanced",
  "agg.word.hot": "aggressive",
  "agg.ariaNoData": "Opening aggression: no data",
  "agg.ariaValue": "Opening aggression {pct}%, {word} style",

  // ── level ring ──
  "level.aria": "FACEIT level {n}",

  // ── player card ──
  "card.stat.matches": "matches",
  "card.stat.confidence": "conf.",
  "card.stat.na": "n/a",
  "card.stat.aggression": "aggression",
  "card.stat.updated": "updated",
  "card.topZones": "Top opening zones",
  "card.lowSample": {
    one: "Low sample · profile built on {n} match, 20 recommended.",
    other: "Low sample · profile built on {n} matches, 20 recommended.",
  },

  // ── backend profile warnings (humanised) ──
  "warn.limitedMatches": "Profile built on a small number of matches",
  "warn.crossMap": "Uses data from other maps, so accuracy is lower",
  "warn.oldMatches": "Most matches in the sample are old",

  // ── profile status / progress ──
  "profile.progressBuilding": "Profile: {used} of {window} matches",
  "profile.pendingProcessing": {
    one: "{n} more match processing",
    other: "{n} more matches processing",
  },

  // ── humanised errors ──
  "err.contextInvalidated": "Extension updated, reload the page.",
  "err.disabled": "Extension is turned off in settings.",
  "err.profileNotFound": "Profile not found.",
  "err.notFound": "Data not found.",
  "err.tooManyRequests": "Too many requests, try again shortly.",
  "err.serviceUnavailable": "Service unavailable, try again later.",
  "err.fetchFailed": "Couldn't fetch the data, try again later.",
  "err.generic": "Something went wrong, try again later.",

  // ── controls (phase / side) ──
  "controls.phase": "Phase",
  "controls.side": "Side",
  "controls.both": "Both",
  "controls.bothShort": "BOTH",

  // ── teams ──
  "team.team1": "Team 1",
  "team.team2": "Team 2",
  "team.patternAggressive":
    "{count} of {total} players prefer aggressive openings, so expect early contact",
  "team.patternTopOpener": "Most aggressive opener: {name} ({pct}%)",
  "team.eloBadgeLabel": "Avg Elo",
  "team.eloTitle":
    "Average team ELO from the values visible in the lobby: {known} of {total} players",

  "streak.winTitle": "Win streak: {n}",
  "streak.lossTitle": "Loss streak: {n}",

  // ── replay / tactical map ──
  "replay.tacticalMap": "Tactical map",
  "replay.matchesCount": {
    one: "{n} match",
    other: "{n} matches",
  },
  "replay.hide": "Hide",
  "replay.expand": "Expand",
  "replay.collapse": "Collapse",
  "replay.expandAria": "Expand the tactical map",
  "replay.collapseAria": "Collapse the tactical map",
  "replay.loadingTitle": "Loading demos and building the map…",
  "replay.loadingBody": "The first run for a player takes a few seconds.",
  "replay.serviceUnavailableTitle": "Service unavailable",
  "replay.serviceUnavailableBody":
    "Couldn't reach the Prefire service. Make sure it's running, or contact support.",

  // ── room replay panel ──
  "panel.pickPlayerPrompt":
    "Pick a player above to see their <b>T and CT defaults</b> from the last 5 matches.",
  "panel.chipTitle": "Show {name}'s T/CT defaults (last 5 matches)",
  "panel.unsupportedNotice":
    "<b>{map}</b> isn't supported yet.<br>The interactive map in the beta works on <b>Mirage</b> only. We'll add this map later.",

  // ── inline roster strip ──
  "inline.scoutTitle":
    "Opening aggression from our demos (share of rounds with early contact)",
  "inline.building": "building",
  "inline.buildingTitle": "Profile is building, demos are still processing",
  "inline.noData": "no data",
  "inline.noDataTitle": "no info on this player",
  "inline.confLabel": "matches",
  "inline.confTitle":
    "Player's matches on this map analysed for the aggression read: {matches} of {window} recommended. The more matches, the more reliable the stat",
  "inline.mapBtn": "Map",
  "inline.mapBtnTitle":
    "Tactical map: how they play CT/T and which nades they throw (last 5 matches)",
  "inline.more": "Details ›",
  "inline.moreTitle": "Open the scout panel",
  "inline.statsTitle": "Last {n} FACEIT matches (5v5)",
  "inline.statsCaption": "Last {n} matches",
  "inline.stMatches": "Matches",
  "inline.stWinrate": "Win rate",
  "inline.stKills": "Kills",
  "inline.stKd": "K/D",
  "inline.stKr": "K/R",
  "inline.stAdr": "ADR",
  "inline.stRws": "RWS",
  "inline.stRating": "Rating",
  "limit.title": "FACEIT is rate-limiting your session",
  "limit.body":
    "\"Action failed\" means FACEIT received too many requests from this session. This happens when several extensions poll FACEIT at once. Disable other FACEIT extensions, or turn off some Prefire features (e.g. lobby player stats) in the settings.",
  "limit.settings": "Prefire settings",
  "limit.close": "Close",

  "hwm.ariaFor": "Shared match history with {name}",
  "hwm.with": "With",
  "hwm.against": "Versus",
  "hwm.matchesNoun": {
    one: "match",
    other: "matches",
  },
  "hwm.winRate": "{pct}% win rate",
  "hwm.now": "now",
  "hwm.agoMin": "{n}m",
  "hwm.agoHour": "{n}h",
  "hwm.agoDay": "{n}d",
  "hwm.agoWeek": "{n}w",
  "hwm.agoMonth": "{n}mo",

  // ── room extras (connect-copy toast + map predictor) ──
  "room.connectToastTitle": "Server IP copied",
  "room.connectToastSub": "The connect command is in your clipboard, paste it into the CS2 console",
  "predict.killsCaption": "kills",
  "predict.samples": {
    one: "{n} match",
    other: "{n} matches",
  },

  // ── room overlay ──
  "room.title": "Prefire scout",
  "room.matchScout": "Match scout",
  "room.serviceDownHeatmaps":
    "Prefire service unavailable, heatmaps won't load. Try again later.",
  "room.quickActions": "Quick actions",
  "room.openProfile": "Open player profile",
  "room.teamHeat": "Team heatmap",
  "room.teamHeatWithMap": "Team heatmap · {map}",
  "room.teamPatterns": "{team} · team patterns",
  "room.teamPatternsEmpty": "Profiles are loading or there's no data yet.",
  "room.err.matchLoadTitle": "Couldn't load the match",
  "room.err.matchNotFoundTitle": "Match not found",
  "room.err.matchNotFoundBody":
    "FACEIT returned no data for this match. Try refreshing the page.",
  "room.empty.pickPlayerTitle": "Pick a player",
  "room.empty.pickPlayerBody": "Click a player chip above.",
  "room.empty.noPlayerInfo": "No info on this player: {name}",
  "room.empty.notEnoughMatches": "Not enough matches on {map} for a profile.",
  "room.empty.serviceOrNoMap": "Service unavailable or no map selected.",
  "room.heat.pickPlayer": "Pick a player above.",
  "room.heat.loading": "Loading profile…",
  "room.heat.noData": "No data for the heatmap.",
  "room.heat.building": "Building profile…",
  "room.heat.noPhaseData": "No {phase} data on the {side} side for this map.",

  // ── profile overlay ──
  "profile.err.faceitLoad": "Couldn't fetch FACEIT data",
  "profile.err.playerNotFoundTitle": "Player not found",
  "profile.err.playerNotFoundBody": "FACEIT found no player with this nickname.",
  "profile.err.serviceTitle": "Prefire service unavailable",
  "profile.err.loadFailedTitle": "Couldn't load",
  "profile.pickMapTitle": "Pick a map",
  "profile.pickMapBody": "Click a map above to load the player's profile for it.",
  "profile.otherSideSuffix": " (other side)",
  "profile.noMapDataTitle": "No data for this map",
  "profile.noMapDataBody":
    "This player hasn't played enough matches on {map} to build a profile. Minimum 5 matches (window: last 30).",

  // ── profile chip ──
  "chip.label": "Prefire: open the scout panel for {name}",

  // ── auto-accept prompt ──
  "autoAccept.ariaLabel": "Auto-accept match",
  "autoAccept.matchFound": "Match found",
  "autoAccept.acceptingIn": "Accepting in {n}s…",
  "autoAccept.cancel": "Cancel",
  "autoAccept.accepted": "Match accepted",
  "autoAccept.cancelled": "Cancelled",
  "autoAccept.automatic": "Automatically",
  "autoAccept.notAccepted": "Match not accepted",

  // ── launcher / settings drawer ──
  "launcher.settingsTitle": "Prefire settings",

  // ── options page ──
  "options.pageTitle": "Prefire settings",
  "options.rail.extension": "Extension",
  "options.rail.matchmaking": "Matchmaking",
  "options.rail.general": "General",
  "options.rail.profile": "Player profile",
  "options.rail.match": "Match room",
  "options.rail.account": "Account",
  "options.rail.help": "Help",
  "options.social.site": "Prefire website",
  "options.social.telegram": "Our Telegram",
  "options.social.github": "Source code on GitHub",
  "options.social.discord": "Our Discord",
  "options.social.discordSoon": "Discord (coming soon)",
  "options.master.title": "Extension enabled",
  "options.master.desc":
    "Prefire's master switch. While off, nothing shows or loads on FACEIT.",
  "options.mm.h": "Auto-accept match",
  "options.mm.note": "Works on any FACEIT page while you're in queue.",
  "options.mm.autoAcceptTitle": "Auto-accept match",
  "options.mm.autoAcceptDesc":
    "As soon as a match is found, it clicks «Ready» for you. On any FACEIT tab.",
  "options.mm.delayTitle": "Delay before accepting",
  "options.mm.delayDesc":
    "How long to wait after «Match found» before clicking «Ready». You can cancel while the countdown runs. «Instantly» clicks with no cancel window.",
  "options.mm.caution":
    "The match will be accepted even when you're away from the PC. If you're not around, better turn this off.",
  "options.general.hideAdsTitle": "Hide FACEIT ads",
  "options.general.hideAdsDesc":
    "Hides «Go premium» banners and other FACEIT ads on every page, including matchmaking and the match room.",
  "options.profile.h": "Player profile overlay",
  "options.profile.enableTitle": "Overlay on the player page",
  "options.profile.enableDesc":
    "Opens the analytics on the right when you visit a player page (<code>faceit.com/players/…</code>).",
  "options.profile.defaultStateTitle": "Default view",
  "options.profile.defaultStateDesc": "Open as a full panel or start with a mini-chip",
  "options.profile.stateSidebar": "Panel",
  "options.profile.stateChip": "Mini-chip",
  "options.profile.stateHidden": "Hidden",
  "options.profile.defaultSideTitle": "Default side",
  "options.profile.defaultSideDesc": "Which side to show first on the heatmap",
  "options.match.h": "Team scout in the room",
  "options.match.autoShowTitle": "Auto-show scout in the match room",
  "options.match.autoShowDesc":
    "Shows the team scout automatically as soon as you open a match room.",
  "options.match.statsTitle": "Player stats in the lobby",
  "options.match.statsDesc":
    "A row per player: matches, win rate, kills, K/D, K/R, ADR, RWS and rating over the last 30 FACEIT matches.",
  "options.match.metTitle": "\"Have we met?\"",
  "options.match.metDesc":
    "Shows whether you've played with or against each other before, based on both players' recent matches.",
  "options.match.teamEloTitle": "Average team ELO",
  "options.match.teamEloDesc":
    "A badge with each team's average ELO and level next to its name in the room header.",
  "options.match.copyIpTitle": "Auto-copy server IP",
  "options.match.copyIpDesc":
    "The moment the match server is ready, the connect command lands in your clipboard, ready to paste into the CS2 console.",
  "options.match.flagTitle": "Region flag",
  "options.match.flagDesc":
    "The player's country flag next to their nickname on the lobby card.",
  "options.match.predictTitle": "Map prediction",
  "options.match.predictDesc":
    "Team advantage estimate per map, based on each player's last 30 matches.",
  "options.match.pickerTitle": "Quick position picker",
  "options.match.pickerDesc":
    "Send your saved message to team chat once the map is selected.",
  "options.match.pickerMapsTitle": "Messages per map",
  "options.match.pickerMapsDesc":
    "Leave a map blank to skip it. The message is sent once per match.",
  "options.match.pickerMsgPlaceholder": "Message",
  "options.help.h": "Help & about",
  "options.help.title": "Prefire scouting overlay",
  "options.help.desc":
    "Break down opponents right over faceit.com: how aggressively they play, where they hold, heatmaps and the tactical map. All before the match starts.",
  "options.help.privacy": "Privacy policy",
  "options.help.version": "version {v}",
  "options.language.title": "Language",
  "options.language.desc": "Prefire interface language. Defaults to your browser language.",
  "options.delay.now": "Instantly",
  "options.delay.sec": "{n} sec",
};

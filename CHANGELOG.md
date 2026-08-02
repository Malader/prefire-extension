# Changelog

Notable changes per release. Dates are release dates; `Unreleased` collects what
is merged to `main` but not yet published to the Chrome Web Store.

## Unreleased

### Added — match-room extras

Five independent features inside the match room, each with its own toggle in
options so any one of them can be switched off without losing the rest of the
room UI. All of them degrade to a dash rather than break: a failed or
rate-limited request never blanks the lobby.

- **Player stats in the lobby** — a row under every roster card with matches,
  win rate, kills, K/D, K/R, ADR, RWS and rating over the player's last 30
  FACEIT matches. Values are colour-tiered (red / white / green / gold).
- **"Have we met?"** — a badge on the card of anyone you have played with or
  against before, opening a popover with the with/against split, the W-L record
  for each, and the list of shared matches linking back to their rooms.
- **Average team ELO** — a badge with each team's average ELO and skill level
  next to its name in the room header. Present on `/scoreboard` too, where the
  roster with ELO is not on screen.
- **Auto-copy server IP** — the `connect` command lands in the clipboard as
  soon as the match server is ready, with a toast showing what was copied. The
  command is only ever read from the room's own UI, never from chat, nicknames
  or team names.
- **Quick position picker** — a floating panel of up to five saved messages
  ("мид мой", "б длина", …); one click sends the callout to team chat.

### Added — supporting work

- A content-script client for FACEIT's internal statistics API, which is the
  only source of per-match RWS and `faceit_rating`. It has per-endpoint
  rate-limit cooldowns, never retries a 429, deduplicates in-flight requests,
  and keeps a persistent cache so a page reload costs zero requests.
- A notice explaining FACEIT's "Action failed" dialog: the request budget is
  shared across the whole session, so extensions polling FACEIT can exhaust it.
  The notice links straight to the toggles above.
- A GitHub icon in the settings rail footer, next to the site and Telegram
  links, opening the public source repository in a new tab.
- The Discord icon in that footer is live: it carries the community invite
  instead of the disabled "coming soon" stub.

### Changed

- The "Have we met?" popover now speaks the same visual language as the rest of
  the panel: one stat card with solid dividers instead of two islands,
  monospaced tabular figures, uppercase labels. Which side of a past match a
  player was on is carried by an ally/enemy colour pair, which leaves green and
  red to mean the result and nothing else. The win-loss bar now draws both
  shares, so a lone loss reads as solid red rather than an empty track.

### Fixed

Found by review of this branch before merge.

- An empty statistics response was treated as a player's real history. When
  FACEIT's own statistics service fails it answers 200 with an empty list
  rather than an error, and an empty array is truthy, so a player with
  thousands of matches played had their row nailed into dashes: the fallback
  never fired, the resume loop skipped them, and the cache held that emptiness
  for half an hour and survived a page reload. Emptiness is now only believed
  when the bulk lifetime call corroborates it, empty answers are cached for a
  minute rather than half an hour, and the map predictor no longer computes a
  zero-match prediction from one.

- `match/v2` shared a rate-limit cooldown with the `stats/v1` service, so a
  single 429 from the bulk-lifetime call also silenced the AVG-ELO badges and
  the display-nickname map — which in turn left FACEIT-anonymized players in
  the lobby with no strip at all.
- Concurrent callers of the same cache key each issued their own request, so
  every room entry cost two identical authenticated `match/v2` calls.
- The signed-in player id persisted for 24 hours with no invalidation, so after
  switching FACEIT accounts "Have we met?" kept answering from the previous
  account's history.
- Switching **Player stats in the lobby** off suppressed only the rendering:
  the per-player request storm and its five-minute resume loop still ran
  whenever "Have we met?" was on. The remediation the rate-limit notice
  suggests now actually reduces traffic.
- The position picker's lowest button sat underneath the launcher button, so
  clicking its right edge opened settings instead of sending the callout.
- The rate-limit notice could be triggered by any player typing "Action failed"
  in room chat, which also burned its 30-minute cooldown.
- Option rows dimmed while **Auto-show scout in match rooms** is off were inert
  to the mouse only — keyboard users could still tab in and toggle them.
- The clipboard-poisoning denylist and the chat-input search were both widened
  to cover more of FACEIT's user-content and foreign surfaces, so a callout
  cannot be typed into the site-wide chat or DM drawer.
- Relative timestamps in the "Have we met?" popover were hardcoded in Russian
  and showed as such in the English UI.
- The AVG-ELO watcher leaked its document-wide observer when the SPA left a
  room from a sub-page, and an earlier attempt to fix that stopped the badges
  from coming back on return. Both are handled by the navigation watcher now.
- A cold load of a room overview mounted the room UI twice, doubling the scout
  batch — twenty player-profile fetches per refresh instead of ten.
- A player with no CS2 history kept a pulsing "loading" stats placeholder
  forever, because the empty-but-final result was never recorded.

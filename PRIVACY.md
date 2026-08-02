# Prefire Privacy Policy

**Version 2.3 · Effective 30 July 2026.** This file mirrors the canonical policy served
by the Prefire API at **`<backend>/privacy`** (bilingual EN/RU, e.g.
`https://<API_DOMAIN>/privacy` in production, and that URL goes into the
Chrome Web Store listing). If the two ever diverge, the served page wins.

Prefire is a browser extension that scouts CS2 opponents inside a FACEIT match room,
backed by a server that analyses public match data. This policy covers the extension,
the Prefire API (including the Tactical Replay viewer), and the Prefire telemetry
service.

**The short version:** the extension reads the public FACEIT IDs of players in the
match room you're viewing and asks our server for a scouting report. Our server builds
those reports from public FACEIT data and public match demos, and stores per-player
gameplay profiles on a rolling window. You don't create accounts or paste any API
keys, because the extension talks only to our server. Telemetry is anonymous and stops
together with the extension: turn Prefire off with its master switch (or uninstall it)
and nothing is sent. Any player can opt out of being profiled, permanently. We sell
nothing to anyone.

## 1. Who we are

Prefire ("we", "us") is an independent, individually operated project for
Counter-Strike 2 players, not affiliated with, endorsed by, or sponsored by FACEIT or
Valve Corporation. Data controller: the individual operator of Prefire,
**prefirecsdev@gmail.com**.

## 2. The scouting flow: what data moves where

### When you open a match room

On FACEIT match-room and player pages (the extension runs nowhere else), it reads from
the page and sends to the Prefire API over HTTPS:

- **Public player identifiers**: FACEIT player IDs and nicknames of the players in
  the room you are viewing (already publicly visible on FACEIT);
- **Match context**: the match/room identifier and the map.

Like any web server, ours sees connection metadata (IP, user-agent), used only for
rate limiting and abuse prevention, never joined to scouting data; technical logs are
kept ≤ 30 days.

### The scouting database (server side)

Built from two public sources: the official **FACEIT Data API** (public rankings,
player profiles, match history) and **publicly available demo recordings** of finished
FACEIT CS2 matches. Stored: player registry (FACEIT ID, nickname, country, ELO/level);
match metadata; derived per-match gameplay features; per-round movement tracks with
grenades and key events (rolling **last 30 matches per map**, Steam ID from the demo
alongside); aggregated per-map profiles (rolling **last 5 matches**). Raw demo files
are **deleted immediately after parsing**. A profile shows what any opponent could
learn by watching the same public demos, only automated.

### Resolving nicknames and rooms

When the extension needs to turn a nickname into a public FACEIT player ID, or read
the public details of a match room, it asks the Prefire API, and our server queries
the official FACEIT Data API using **Prefire's own server credentials**. You never
create, paste or store any API keys, and no FACEIT credentials of yours are involved.

### Local settings

Toggles and overlay dock side stay on your device and never leave it.

## 3. What we do NOT do

- No accounts, names, emails, passwords, or FACEIT/Steam login credentials.
- No browsing history; no activity outside `faceit.com` pages (no permissions for it).
- No real-time or in-game data, only public finished matches.
- No ad identifiers, no cross-site tracking, no data brokers, **no selling personal
  data**.

Prefire's use of information complies with the Chrome Web Store User Data Policy,
including its Limited Use requirements.

## 4. Purposes and legal bases (GDPR)

| Processing | Legal basis |
|---|---|
| Handling your scouting request | Art. 6(1)(b): performing the service you request |
| Scouting database from public match data | Art. 6(1)(f): legitimate interests |
| Telemetry & error reports | Art. 6(1)(f): legitimate interests (anonymous, stops with the extension's master switch or uninstall) |
| Rate limiting, security logs | Art. 6(1)(f): legitimate interests |

**Balancing note:** the scouting data was already made public through ranked play
(public rankings, match records, demos); it concerns in-game conduct only, never
private life or special categories; no legally significant automated decisions; the
interest is mutual (every profiled player can scout their own opponents). The right to
object is honoured **unconditionally** (section 7).

## 5. Telemetry, and why it is anonymous

Builds without a telemetry endpoint send **nothing at all**. When active, the
extension sends: a random install UUID and session id (not linked to FACEIT/Steam/
name/email/IP identity), coarse feature events from a fixed allowlist plus extension
version, and a periodic online heartbeat. The server stores a coarse browser/OS family
derived from the user-agent (never the full string); the IP is used transiently for
rate limiting and is not stored with events. Sub-processors when enabled: **PostHog**
(product analytics: events + install id) and **Sentry** (crash reports, relayed
through our server so your IP is never exposed to Sentry). Telemetry stops together
with the extension: the master switch in the Prefire settings turns the whole
extension off (events, heartbeats and error reports included) and uninstalling
removes everything. Telemetry is never required for scouting features to work.

## 6. Recipients, transfers, retention

Recipients: our hosting providers; FACEIT (our servers fetch public data, including
lookups made for your scouting request); PostHog and Sentry (Functional Software,
Inc.) for telemetry only.
Transfers outside your jurisdiction rely on safeguards such as EU SCCs or the EU–US
Data Privacy Framework. Retention: raw demos are deleted after parse; movement tracks keep a
rolling last 30 matches per map; profiles keep the last 5 until objection; telemetry
events ≤ 12 months; presence rows purged after 90 idle days; technical logs ≤ 30 days;
local extension data stays until you clear it; the opt-out suppression list keeps the
player id only, indefinitely (that is what keeps the opt-out working).

## 7. Profile takedown and opt-out, for any player

**You do not need to use Prefire to opt out of it.** Email
**prefirecsdev@gmail.com** with your FACEIT profile URL or nickname (we'll ask for a
proportionate proof of account control). We delete your movement tracks, features,
aggregated profiles and cached reports, and add your player ID to a permanent
suppression list, so the pipeline skips suppressed players at ingestion and the API
never serves them. Done within 30 days, with confirmation. Basic public facts
(nickname, rating, match participation) may re-enter our match registry as part of
public ranking data, but are never again used to build a behavioural profile.
Extension users: uninstalling stops all processing on your side and removes all local
data.

## 8. Your rights, children, changes

Under GDPR (and equivalents) you may request access, rectification, erasure,
restriction, portability, and object to legitimate-interest processing (section 7),
and you may complain to your supervisory authority. Prefire is not directed at
children under 16; contact us for priority removal. Policy changes update the version
and date above; material changes are noted in the store listing and release notes.

**Contact:** prefirecsdev@gmail.com

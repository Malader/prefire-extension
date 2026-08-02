# Prefire

Prefire scouts your CS2 opponents while you are still sitting in the FACEIT
lobby. It reads the roster of the room you have open, asks my server for a report
on each player, and draws the answer over the page: where they tend to hold, how
often they take the opening duel, how they have been playing lately.

Chrome and Edge, Manifest V3. TypeScript and Vite, no UI framework.

## Install

[Get it from the Chrome Web Store](https://chromewebstore.google.com/detail/faceit-prefire-cs2-heatma/cmoigifngdjmkndajgkhdgemldlekfcn),
which is also how Edge users install it. More about the project at
[prefirecs.com](https://prefirecs.com/).

You can also build it yourself from this repository, which is what the Build
section below covers.

## Why the source is here

I publish it because "trust me, it's fine" is not a reasonable thing to ask of
anyone installing a browser extension. If you came here to find out what this
thing does on your machine, read the next two sections and then go look at the
files yourself.

## What leaves your browser

The extension talks to exactly one server, and it sends only:

- the public FACEIT player IDs and nicknames of the people in the room you
  currently have open, which anyone looking at that page can already see
- the match ID and the map

Nothing else. The server answers with the scouting report, which it builds from
public FACEIT records and public match demos.

### What it does not do

You never create an account, sign in, or paste a token anywhere. There is no
login. When the backend needs something from the FACEIT API it uses its own
credentials, never yours.

It cannot see your browsing history, your other tabs, or any other site. The
manifest asks for `faceit.com` and for the backend, and Chrome does not grant it
anything beyond that.

This build sends no analytics at all. `TELEMETRY_BASE_URL` and `SENTRY_DSN` in
[`src/shared/constants.ts`](src/shared/constants.ts) are empty strings, and
because they are empty string literals the bundler can prove the reporting code
unreachable and drops it from the output. Switching that on would take a new host
in the manifest and a new release, so it cannot happen quietly underneath an
install you already have.

No ad identifiers, no cross-site tracking, and I sell nothing to anybody. Your
settings never leave your device.

[PRIVACY.md](PRIVACY.md) has the full policy, including how the server side data
gets built and how any player can have their own profile deleted.

## Reading the code yourself

There is not much to check. These are the files that matter:

| Question | Where to look |
|---|---|
| What can it reach at all? | [`src/manifest.ts`](src/manifest.ts). Every permission has a comment saying why it is there |
| What does it send, and where? | [`src/background/backend-api.ts`](src/background/backend-api.ts). Every backend request in the codebase lives in this one file |
| What else touches the network? | [`src/content/room/faceit-internal-api.ts`](src/content/room/faceit-internal-api.ts), the one deliberate exception, which calls FACEIT's own public endpoints from the page |
| What does it change on the page? | [`src/content/shared/injected-attrs.js`](src/content/shared/injected-attrs.js). Everything the extension injects is stamped with one of these markers |
| What is stored on my machine? | [`src/background/settings.ts`](src/background/settings.ts) |
| Is telemetry really off? | [`src/shared/telemetry.ts`](src/shared/telemetry.ts) and [`src/shared/sentry.ts`](src/shared/sentry.ts). Both do nothing while the base URL is empty |

What makes this auditable at all is that content scripts never touch the network
themselves, apart from that one exception. Everything else goes through the
service worker, so `backend-api.ts` is the complete inventory of outbound
traffic.

The DOM footprint is declared too. Every element the extension adds carries a
`data-prefire-*` attribute or a fixed host id, so a single selector finds all of
it.

## Features

Everything lives in the match room or on a player page, each piece has its own
toggle, and one master switch turns the lot off.

- Match scout panel: per-player heatmaps and opening-duel aggression for the
  whole lobby, plus an aggregated team view.
- Roster strips: a compact row under each player card with matches, win rate,
  K/D, ADR, RWS and rating over their recent games.
- Tactical replay, an embedded viewer for a player's movement on a map.
- Profile overlay, the same scouting data on a FACEIT profile page.
- Have we met: flags anyone you have queued with or against before, with the
  win-loss record and links back to those matches.
- Average team ELO in the room header.
- Map veto predictor: per-map win rate and average kills while the teams are
  banning.
- Quick callouts, saved messages you can drop into team chat in one click.
- Auto-accept takes a found match after a countdown you can cancel. This one is
  deliberately paranoid. It finds the accept button by its visible label instead
  of FACEIT's CSS classes, and it refuses to click "Accept" on party invites,
  friend requests, cookie banners and consent dialogs. If it cannot put a cancel
  button somewhere you would actually see it, it does not accept at all.
- Ad hider, a CSS rule that hides FACEIT's own promo banners.

## Build

```bash
npm install
npm run build
```

Then open `chrome://extensions`, turn on developer mode, choose "Load unpacked"
and point it at `dist/`.

### Checking a build against the published one

The store build comes from this source. To compare them, unpack the installed
extension (Chrome keeps it under your profile in `Extensions/<id>/<version>/`)
and diff its `manifest.json` against the one `npm run build` writes. Permissions
and host permissions should match exactly.

The bundled JavaScript is minified, so it will not diff line by line. The
manifest is the part that decides what the extension is allowed to do, and that
one is readable on both sides.

## Development

```bash
npm run dev        # vite dev server, rebuilds dist/ as you edit
npm test           # unit tests (vitest + happy-dom)
npm run test:watch
npm run lint       # tsc --noEmit
```

Unpacked builds show a developer zone in the options page with a backend URL
field, so you can point the extension at a backend running on your own machine.
Store installs do not get it.

### Layout

```
src/
  background/    MV3 service worker: all backend requests, settings, message router
  content/       injected into FACEIT pages
    room/        the match room: scout panel, roster strips, veto predictor
    profile/     the player page overlay
    auto-accept/ match-ready detection and the countdown
    launcher/    the rail button and settings drawer
    shared/      shadow-DOM shell, injected-node markers, feature gating
  render/        pure renderers: heatmaps, meters, radar transforms. No page DOM
  shared/        API types, constants, i18n, messaging
  popup/         toolbar popup
  options/       settings page
tests/unit/      vitest
```

Renderers in `src/render/` take data and produce DOM or canvas, and know nothing
about FACEIT's page. Page integration all lives in `src/content/`.

## Reporting problems

Bugs and feature requests go in an issue. For anything security related, read
[SECURITY.md](SECURITY.md) first and please do not open a public issue.

## License

Source-available under the PolyForm Strict License 1.0.0. Full text in
[LICENSE.md](LICENSE.md).

Reading it, studying it, building it and running it yourself: all fine.
Redistributing it, publishing a fork, or shipping your own product on top of it:
not fine. The source is here so people can audit what they install, and it took
months to write. If you want to do something the license does not allow, ask me.

Patches are welcome and the license is not meant to scare them off.
[CONTRIBUTING.md](CONTRIBUTING.md) explains how that works.

Prefire is an independent project, not affiliated with, endorsed by, or sponsored
by FACEIT or Valve.

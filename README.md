# <img src="public/icons/48.png" width="32" height="32" alt=""> Prefire for FACEIT

Compare CS2 players before the first round. Prefire adds recent form, season peak ELO and shared match history to the FACEIT lobby. During veto, you can compare how both teams have played each map.

**[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/cmoigifngdjmkndajgkhdgemldlekfcn)** · [Build locally](#build-locally) · [Permissions](PRIVACY.md) · [Changelog](CHANGELOG.md)

![Prefire in a sample lobby with team ELO, player cards and the tactical map](docs/lobby.png)

## Public build 2.16.2

The browser client reads live data from FACEIT. Click a form badge to see a player's recent results, or open a shared match to see whether you played together or against each other. You can also enable **FACEIT on Steam** to see a player's linked account on their Steam profile.

**What does DEMO mean?** The public build uses a fictional map, fixed stats and sample routes for scouting reports, heatmaps and replays. The example stays the same when you select another player. The screenshots use fictional players throughout.

The public build makes no requests to Prefire servers. The store extension uses those services for match analysis, so building this repository won't reproduce the store package.

[View the heatmap and form breakdown](docs/heatmap.png) · [View the player profile](docs/profile.png)

## Build locally

Use Node.js 24 and npm. The tests run locally with synthetic data, without a FACEIT account.

```sh
npm ci
npm test
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Select **Load unpacked** and choose the generated `dist` folder.
3. If you have the store version installed, disable one copy. Reload your FACEIT tabs.

> **Before you queue**
> Auto-accept is on by default. Prefire clicks the ready button after three seconds unless you cancel or accept manually. If it can't read your settings, you'll need to accept the match yourself. You can turn off **Auto-accept match** under **Matchmaking**.
>
> Prefire can also copy the server command and send your saved position to team chat. If you have the same room open in two tabs, only one tab sends the message. Prefire leaves your drafts alone.

## How a lobby card gets its data

1. The [room controller](src/content/room/index.ts) follows navigation inside FACEIT and stops watching a room when you leave it.
2. The [roster](src/content/room/room-inline-layer.ts) matches each displayed nickname to a player card. If FACEIT doesn't return the roster, the cards stay hidden.
3. The [request queue](src/content/room/faceit-requests.ts) shares pending lookups and respects server cooldowns. [Response parsers](src/content/room/faceit-internal-api.ts) turn the results into typed match records.
4. The [stats calculation](src/content/room/recent-stats.ts) keeps missing values separate from zeros. The [renderer](src/content/room/room-inline.ts) updates each card as its data arrives.

On profile pages, the client looks for a unique nickname match in the local lobby cache. Without one, the header shows only the nickname.

## Code guide

| Area | Start here |
| --- | --- |
| Permissions and background tasks | [Manifest](src/manifest.ts) · [Service worker](src/background/index.ts) |
| Auto-accept | [Settings and cancellation](src/content/auto-accept/index.ts) · [Ready check](src/content/auto-accept/ready-check.ts) · [Countdown](src/content/auto-accept/delayed-accept.ts) |
| Team chat | [Map selection and tab coordination](src/content/room/position-picker.ts) · [Sending a message](src/content/room/chat-send.ts) |
| Shared matches | [Cross-tab coordination](src/background/hwm-session.ts) · [Tests](tests/encounters.test.mjs) |
| Player stats | [Recent matches](src/content/room/recent-stats.ts) · [Tests](tests/recent-stats.test.mjs) |
| Settings | [Popup and drawer](src/options/options.ts) · [Storage](src/background/settings.ts) · [Map message tests](tests/map-messages.test.mjs) |
| Steam profiles | [Widget](src/content/steam/widget.ts) · [Account lookup](src/background/steam-widget.ts) |
| Local examples | [Sample report](src/background/sample.ts) · [Replay](src/replay/index.html) |

## Feedback and license

[Report a bug](CONTRIBUTING.md) or [report a security issue privately](SECURITY.md). The source is available under the [PolyForm Strict License 1.0.0](LICENSE.md).

Prefire is an independent project. FACEIT and Valve do not sponsor or endorse it.

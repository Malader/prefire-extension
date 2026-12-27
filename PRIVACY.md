# Permissions and data use

This page describes the public build of Prefire 2.16.2. The Chrome Web Store version also uses Prefire servers for scouting reports and replays. The public build replaces those features with local examples.

## What the browser does

| Feature | Where data goes |
| --- | --- |
| Lobby and profiles | The browser reads the page and requests the roster, player records, recent games and season data from FACEIT. |
| Shared matches and notifications | The client uses your signed-in FACEIT session to match players and notifications to games. Recent results stay in the browser. Shared matches are cached for the browser session. |
| Counter-Strike playtime | The browser sends the public Steam ID to DecAPI. If you grant Steam access, it can also check Steam Community for missing playtime. You can switch this off in Match room. |
| FACEIT on Steam | When enabled, the widget sends the profile owner's public Steam ID to FACEIT to find the linked account. It requests stats using the FACEIT player ID. |
| Server ping | The browser estimates latency by sending short requests to the match server or a regional test host. You can turn off Server ping in Match room. |
| Match actions | Auto-accept clicks the ready button. The position picker can post your saved message in team chat when the map is selected. Auto-copy puts the server command on your clipboard. |

Services your browser contacts can see your IP address. This build has no analytics or error reporting service.

## Permissions

The [manifest](src/manifest.ts) grants access to FACEIT. Steam Community is optional. The client uses `storage` for settings and caches, `scripting` for the optional Steam widget and `clipboardWrite` for the server command.

The browser saves your language, colors, messages by map and optional background photo in local extension storage. A saved message leaves the browser if the position picker sends it to your team. Changing the background keeps your photo on the device. Choose **Remove photo** in **Appearance** to delete the WebP copy.

To prevent duplicate messages across tabs, the position picker stores up to ten match ID and map pairs locally. It keeps the message text in your settings, separate from that history.

Removing the extension clears its local storage. Messages already sent to team chat remain on FACEIT.

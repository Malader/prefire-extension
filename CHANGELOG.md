# Public builds

## 2.16.2

The public client now includes season ELO, recent form, shared match history, map comparisons, notification details and an optional Steam profile widget. Settings and player cards support 15 languages.

### Match room

- Player cards update individually as FACEIT returns data. When FACEIT limits requests, the client waits before trying again.
- Auto-accept waits for the current settings and checks whether you cancelled in another tab. If either check fails, you can still accept manually.
- Accepting manually or leaving the page stops the countdown. Prefire won't click the button a second time.
- Tabs coordinate to send one position message per match. A slow chat update no longer triggers a second send. Prefire leaves drafts intact and skips automatic sending if it can't check the send history or lock it across tabs.
- The map and replay panels display local examples marked **DEMO**. This build does not connect to Prefire servers.

### Settings

- The toolbar popup and the settings drawer share updates. Two quick changes can now be saved together.
- You can close the popup immediately after editing a position. Clearing one map's message preserves the others.
- Updates from another window leave the text and selection in the active field alone until you move out of it.

## 0.1.1

First public snapshot of the browser extension.

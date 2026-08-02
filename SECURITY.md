# Security policy

## Reporting a vulnerability

Mail me at **prefirecsdev@gmail.com**. Please do not open a public issue for a
security problem.

Tell me what the issue is, how to reproduce it, and what someone could actually
do with it. Attach a proof of concept if you have one.

You will hear back from me within 72 hours. If the report holds up I will tell
you roughly when the fix lands, and again once it ships. I will credit you in the
release notes unless you would rather I did not.

## Scope

This repository and the published extension. That covers anything letting a page,
a site, or another extension read data it should not, run code in the extension's
context, or make the extension act without the user asking for it.

FACEIT's own website and services are not mine to fix. Report those to FACEIT.

## What the extension can reach

Worth knowing up front, because it bounds what a bug in here could possibly do.
The manifest declares two host permissions and nothing else:

- `https://*.faceit.com/*`, so the content scripts can read the match room you
  are looking at
- the Prefire backend, so the service worker can fetch scouting data

Beyond `storage`, `alarms` and `clipboardWrite`, it asks for no permissions at
all. No browsing history, no other tabs, no cookies from other sites, and it
never reads your clipboard. If you find something that contradicts any of that, I
want to hear about it.

## Supported versions

The most recent published release, and only that one.

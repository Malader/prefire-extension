import { defineManifest } from "@crxjs/vite-plugin";

import { DEFAULT_BACKEND_URL } from "./shared/constants";

// Derived from the backend origin constant, so the manifest cannot grant access
// to a host that is not declared in src/shared/constants.ts.
const BACKEND_ORIGIN_PATTERN = `${new URL(DEFAULT_BACKEND_URL).origin}/*`;

// Prefire is an independent project. It is not affiliated with, endorsed by, or
// sponsored by FACEIT or Valve Corporation.
export default defineManifest(({ mode }) => ({
  manifest_version: 3,
  name: "FACEIT Prefire: CS2 Heatmaps & Lobby Radar",
  version: "0.1.1",
  description:
    "Scout your FACEIT opponents inside the lobby. See how they peek, where they hold and what nades they throw before round one.",
  icons: {
    "16": "icons/16.png",
    "32": "icons/32.png",
    "48": "icons/48.png",
    "128": "icons/128.png",
  },
  action: {
    default_popup: "src/popup/popup.html",
    default_icon: {
      "16": "icons/16.png",
      "32": "icons/32.png",
      "48": "icons/48.png",
    },
  },
  options_page: "src/options/options.html",
  // Lock the extension-pages CSP to the safe MV3 default so it is documented and
  // explicit: only self-hosted scripts, no remote/eval, objects and <base> are
  // restricted to self. (MV3 still allows inline styles by default.)
  content_security_policy: {
    extension_pages: "script-src 'self'; object-src 'self'; base-uri 'self'",
  },
  background: {
    service_worker: "src/background/index.ts",
    type: "module",
  },
  content_scripts: [
    {
      // Site-wide launcher: docks the Prefire button into FACEIT's native right
      // rail and owns the settings drawer. Present on every faceit.com page.
      matches: ["https://www.faceit.com/*"],
      js: ["src/content/launcher/index.ts"],
      // document_start: run immediately and start watching for the rail, instead
      // of waiting for the page `load` event (which on FACEIT's heavy SPA is
      // several seconds out). The button then docks the instant FACEIT renders
      // the rail. The code tolerates a not-yet-parsed <body>/<head>.
      run_at: "document_start",
    },
    {
      // Site-wide auto-accept: watches for FACEIT's "match ready" popup (which
      // can appear on any page while queued) and clicks Ready. Site-wide, and in
      // all frames in case FACEIT renders the popup inside an embedded frame.
      matches: ["https://www.faceit.com/*"],
      js: ["src/content/auto-accept/index.ts"],
      run_at: "document_end",
      all_frames: true,
    },
    {
      // Site-wide, NOT /*/players/*: FACEIT routes client-side, and Chrome only
      // injects content scripts on document load, a URL-scoped script never
      // appears on pages reached via SPA navigation. The script gates itself by
      // URL at runtime (ProfileNavigationWatcher) and is dormant elsewhere.
      matches: ["https://www.faceit.com/*"],
      js: ["src/content/profile/index.ts"],
      run_at: "document_end",
    },
    {
      // Site-wide, NOT /*/cs2/room/*, for the same SPA reason: queue accept /
      // clicking into a live match navigates client-side, so a room-scoped
      // script was simply absent there (no inline strips, no replay panel).
      // RoomNavigationWatcher mounts/unmounts the UI by URL at runtime.
      matches: ["https://www.faceit.com/*"],
      js: ["src/content/room/index.ts"],
      run_at: "document_end",
    },
    {
      // Site-wide ad-hider: injects a CSS block that hides FACEIT's own
      // "Go premium" upsell banners / ad slots. document_start so the rule is
      // in place before the first ad paints. Gated by the hideAdsEnabled
      // feature switch via the shared enabled-gate (added/removed live).
      matches: ["https://www.faceit.com/*"],
      js: ["src/content/ad-hider/index.ts"],
      run_at: "document_start",
    },
  ],
  web_accessible_resources: [
    {
      // The settings drawer frames the options page; faceit.com must be allowed
      // to embed it.
      resources: ["src/options/options.html"],
      matches: ["https://*.faceit.com/*"],
    },
  ],
  // These are the ONLY hosts the extension can reach. Note what is absent:
  // open.faceit.com is not listed, because FACEIT Data API lookups go through
  // the backend proxy rather than straight from your browser, and no analytics
  // or advertising host appears here at all.
  host_permissions: [
    // faceit.com, so the content scripts can read the match room you are
    // looking at. The extension runs on no other site.
    "https://*.faceit.com/*",
    // The backend, so the service worker can fetch scouting profiles and radar
    // images. Derived from DEFAULT_BACKEND_URL above.
    BACKEND_ORIGIN_PATTERN,
    // Loopback addresses are requested ONLY in development builds, so a build
    // installed from the store never asks for access to anything running on
    // your own machine. Dev build: `npm run build:dev`.
    ...(mode === "development"
      ? ["http://localhost/*", "http://127.0.0.1/*"]
      : []),
  ],
  // storage: your settings, kept on your device.
  // alarms: the periodic timers the service worker schedules for itself.
  // clipboardWrite: the fallback path for copying a match server's connect
  //   command, used when the page is not focused and navigator.clipboard is
  //   unavailable. Nothing is ever read from your clipboard.
  permissions: ["storage", "alarms", "clipboardWrite"],
}));

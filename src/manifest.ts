import { defineDynamicResource, defineManifest } from "@crxjs/vite-plugin";
import { STEAM_COMMUNITY_PERMISSION } from "./shared/constants";

export default defineManifest({
  manifest_version: 3,
  name: "__MSG_extName__",
  default_locale: "en",
  version: "2.16.2",
  version_name: "2.16.2 (public build)",
  description: "__MSG_extDescription__",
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
  content_security_policy: {
    extension_pages: "script-src 'self'; object-src 'self'; base-uri 'self'",
  },
  background: {
    service_worker: "src/background/index.ts",
    type: "module",
  },
  // Match rooms and profiles can open without a page load. Each script watches
  // navigation and mounts its UI only while the matching view is visible.
  content_scripts: [
    {
      matches: ["https://www.faceit.com/*"],
      js: ["src/content/launcher/index.ts"],
      run_at: "document_start",
    },
    {
      matches: ["https://www.faceit.com/*"],
      js: ["src/content/auto-accept/index.ts"],
      run_at: "document_end",
      all_frames: true,
    },
    {
      matches: ["https://www.faceit.com/*"],
      js: ["src/content/profile/index.ts"],
      run_at: "document_end",
    },
    {
      matches: ["https://www.faceit.com/*"],
      js: ["src/content/room/index.ts"],
      run_at: "document_end",
    },
    {
      matches: ["https://www.faceit.com/*"],
      js: ["src/content/ad-hider/index.ts"],
      run_at: "document_start",
    },
    {
      matches: ["https://www.faceit.com/*"],
      js: ["src/content/classic-levels/index.ts"],
      run_at: "document_start",
    },
    {
      matches: ["https://www.faceit.com/*"],
      js: ["src/content/notifications/index.ts"],
      run_at: "document_end",
    },
  ],
  web_accessible_resources: [
    defineDynamicResource({ matches: [STEAM_COMMUNITY_PERMISSION] }),
    {
      resources: ["wallpapers/*.svg"],
      matches: ["https://www.faceit.com/*"],
    },
    {
      resources: ["src/options/options.html", "src/replay/index.html"],
      matches: ["https://*.faceit.com/*"],
    },
    {
      resources: ["fonts/*.woff2"],
      matches: ["https://*.faceit.com/*"],
    },
  ],
  host_permissions: ["https://*.faceit.com/*"],
  // Steam access is requested from settings when the user enables a Steam feature.
  optional_host_permissions: [STEAM_COMMUNITY_PERMISSION],
  permissions: ["storage", "clipboardWrite", "scripting"],
});

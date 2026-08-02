/**
 * Site-wide launcher content script. Runs on every faceit.com page where the
 * native right rail exists, and provides the single entry point to the
 * extension's settings: a square button docked in FACEIT's icon rail that
 * toggles a settings drawer.
 *
 * The match scout overlay is intentionally NOT opened here. It opens
 * contextually from the room and profile scripts instead.
 *
 * Master switch: nothing mounts until `extensionEnabled` has been read, and the
 * button and drawer are removed live when it is switched off. The toolbar popup
 * stays reachable so it can be switched back on. See ../shared/enabled-gate.ts.
 */

import { gateContentScript, type EnabledGateHooks } from "../shared/enabled-gate";
import { gateLanguage } from "../shared/language-gate";
import { t } from "../../shared/i18n";
import { createSettingsPanel, type SettingsPanel } from "./settings-panel";
import { mountRailLauncher, type RailLauncher } from "./rail-launcher";
import {
  mountRateLimitNotice,
  type RateLimitNoticeHandle,
} from "../shared/rate-limit-notice";

let panel: SettingsPanel | null = null;
let launcher: RailLauncher | null = null;
let limitNotice: RateLimitNoticeHandle | null = null;

function mountLimitNotice(): void {
  limitNotice?.destroy();
  // "Action failed" means FACEIT has hit the request limit for this session.
  // The notice explains why and links to the settings, where features that make
  // extra requests can be turned off.
  limitNotice = mountRateLimitNotice({
    strings: {
      title: t("limit.title"),
      body: t("limit.body"),
      settingsLabel: t("limit.settings"),
      closeLabel: t("limit.close"),
    },
    onOpenSettings: () => panel?.open(),
  });
}

const hooks: EnabledGateHooks = {
  start(): void {
    panel = createSettingsPanel();
    launcher = mountRailLauncher({
      title: t("launcher.settingsTitle"),
      onClick: () => panel?.toggle(),
    });
    mountLimitNotice();
  },
  stop(): void {
    launcher?.destroy();
    launcher = null;
    panel?.destroy();
    panel = null;
    limitNotice?.destroy();
    limitNotice = null;
  },
};

// Language first (FIFO before the enabled gate's read). A live language change
// re-localises the rail button + drawer IN PLACE, it must NOT tear them down:
// destroying the launcher would close the settings drawer the user just used to
// pick the language (the "extension closes itself on language switch" bug). The
// framed options page re-localises its own contents.
gateLanguage(() => {
  launcher?.relocalize(t("launcher.settingsTitle"));
  panel?.relocalize();
  // The notice is rebuilt with the new strings rather than relocalised in
  // place, since it is shown rarely.
  if (limitNotice) mountLimitNotice();
});

gateContentScript(hooks);

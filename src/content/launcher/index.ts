import { gateContentScript, type EnabledGateHooks } from "../shared/enabled-gate";
import { gateLanguage } from "../shared/language-gate";
import { t } from "../../shared/i18n";
import { createSettingsPanel, type SettingsPanel } from "./settings-panel";
import { mountRailLauncher, type RailLauncher } from "./rail-launcher";
import { mountRateLimitNotice, type RateLimitNoticeHandle } from "../shared/rate-limit-notice";
import { injectPageFonts, removePageFonts } from "../shared/page-fonts";
import { mountAppearance } from "../appearance";

let panel: SettingsPanel | null = null;
let launcher: RailLauncher | null = null;
let limitNotice: RateLimitNoticeHandle | null = null;
let removeAppearance: (() => void) | null = null;

function mountLimitNotice(): void {
  limitNotice?.destroy();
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
    removeAppearance = mountAppearance();
    injectPageFonts();
    panel = createSettingsPanel();
    launcher = mountRailLauncher({
      title: t("launcher.settingsTitle"),
      onClick: () => panel?.toggle(),
    });
    mountLimitNotice();
  },
  stop(): void {
    removeAppearance?.();
    removeAppearance = null;
    launcher?.destroy();
    launcher = null;
    panel?.destroy();
    panel = null;
    limitNotice?.destroy();
    limitNotice = null;
    removePageFonts();
  },
};
gateLanguage(() => {
  launcher?.relocalize(t("launcher.settingsTitle"));
  panel?.relocalize();
  if (limitNotice) mountLimitNotice();
});
gateContentScript(hooks);

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  findActionFailedDialog,
  LIMIT_NOTICE_ID,
  mountRateLimitNotice,
  type RateLimitNoticeHandle,
} from "../../src/content/shared/rate-limit-notice";

const STRINGS = {
  title: "FACEIT ограничивает вашу сессию",
  body: "Слишком много запросов…",
  settingsLabel: "Настройки Prefire",
  closeLabel: "Закрыть",
};

let handle: RateLimitNoticeHandle | null = null;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  handle?.destroy();
  handle = null;
  vi.useRealTimers();
  document.body.innerHTML = "";
});

function injectFaceitDialog(): HTMLElement {
  const dialog = document.createElement("div");
  dialog.innerHTML = `<div role="dialog"><h2>Action failed</h2>
    <p>Мы не смогли выполнить ваше действие.</p><button>ЗАКРЫТЬ</button></div>`;
  document.body.appendChild(dialog);
  return dialog;
}

describe("findActionFailedDialog", () => {
  it("matches the exact English title and the Russian body", () => {
    injectFaceitDialog();
    expect(findActionFailedDialog(document)).not.toBeNull();
    document.body.innerHTML = "<h2>Мы не смогли выполнить ваше действие. Пожалуйста…</h2>";
    expect(findActionFailedDialog(document)).not.toBeNull();
  });

  it("does NOT fire on the same text typed by a player in chat", () => {
    // Otherwise anyone in the lobby could raise the notice for everyone at once,
    // and burn the half-hour cooldown, after which a real error could no longer
    // be shown.
    document.body.innerHTML = `
      <div class="ChatMessageList__Container-sc-x">
        <span>Action failed</span>
        <span>мы не смогли выполнить ваше действие</span>
      </div>
      <div class="MessageBody__Text-sc-x">Action failed</div>`;
    expect(findActionFailedDialog(document)).toBeNull();
  });

  it("ignores unrelated text and our own UI", () => {
    document.body.innerHTML = "<h2>Match ready</h2><div>action failed to load image</div>";
    expect(findActionFailedDialog(document)).toBeNull();
    document.body.innerHTML = `<div data-prefire-limit-notice><h2>Action failed</h2></div>`;
    expect(findActionFailedDialog(document)).toBeNull();
  });
});

describe("mountRateLimitNotice", () => {
  async function flush(): Promise<void> {
    await vi.advanceTimersByTimeAsync(3500); // the safety-net scan interval
  }

  it("shows OUR notice when FACEIT's dialog appears, with settings + close", async () => {
    const onOpenSettings = vi.fn();
    handle = mountRateLimitNotice({ strings: STRINGS, onOpenSettings });
    injectFaceitDialog();
    await flush();
    const host = document.getElementById(LIMIT_NOTICE_ID)!;
    expect(host).not.toBeNull();
    const card = host.shadowRoot!.querySelector(".ln")!;
    expect(card.textContent).toContain(STRINGS.title);
    expect(card.textContent).toContain(STRINGS.body);
    host.shadowRoot!.querySelector<HTMLButtonElement>(".ln-btn.primary")!.click();
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(document.getElementById(LIMIT_NOTICE_ID)).toBeNull(); // closed
  });

  it("respects the cooldown: a second dialog within it shows nothing", async () => {
    handle = mountRateLimitNotice({ strings: STRINGS, onOpenSettings: vi.fn() });
    const dialog = injectFaceitDialog();
    await flush();
    document.getElementById(LIMIT_NOTICE_ID)!
      .shadowRoot!.querySelector<HTMLButtonElement>(".ln-btn.ghost")!.click();
    dialog.remove();
    injectFaceitDialog(); // FACEIT fails again, but the cooldown is still running
    await flush();
    expect(document.getElementById(LIMIT_NOTICE_ID)).toBeNull();
  });

  it("auto-hides and is removed by destroy()", async () => {
    handle = mountRateLimitNotice({ strings: STRINGS, onOpenSettings: vi.fn() });
    injectFaceitDialog();
    await flush();
    expect(document.getElementById(LIMIT_NOTICE_ID)).not.toBeNull();
    await vi.advanceTimersByTimeAsync(21_000); // auto-hide
    expect(document.getElementById(LIMIT_NOTICE_ID)).toBeNull();
    handle.destroy();
    handle = null;
  });
});

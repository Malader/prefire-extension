import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractConnectCommand as extractForChatGuard } from "../../src/content/room/connect-copy";

describe("extractConnectCommand — chat excluded (clipboard poisoning)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("ignores a connect command typed into the room chat", () => {
    document.body.innerHTML = `
      <div class="ChatMessageList__Container-sc-x">
        <span>connect 6.6.6.6:27015; password gotcha</span>
      </div>`;
    expect(extractForChatGuard(document)).toBeNull();
  });

  it("ignores a steam:// link rendered inside the chat", () => {
    document.body.innerHTML = `
      <div class="Chat__Holder-sc-x">
        <a href="steam://connect/6.6.6.6:27015">join my server</a>
      </div>`;
    expect(extractForChatGuard(document)).toBeNull();
  });

  it("still picks the room UI command up while a chat decoy is present", () => {
    document.body.innerHTML = `
      <div class="Chat__Holder-sc-x"><span>connect 6.6.6.6:27015</span></div>
      <div class="MatchServer__Info-sc-x"><span>connect 1.2.3.4:27015</span></div>`;
    expect(extractForChatGuard(document)).toBe("connect 1.2.3.4:27015");
  });

  it("ignores commands inside nicknames / team names (user-controlled text)", () => {
    document.body.innerHTML = `
      <span class="Nickname__Name-sc-x">connect 6.6.6.6:27015</span>
      <div class="TeamName__Holder-sc-x">connect 7.7.7.7:27015</div>`;
    expect(extractForChatGuard(document)).toBeNull();
  });

  it("ignores commands in premade / party names and chat message bodies", () => {
    document.body.innerHTML = `
      <div class="Premade__Label-sc-x">connect 6.6.6.6:27015</div>
      <div class="RosterParty__Container-sc-x"><span>connect 7.7.7.7:27015</span></div>
      <div class="MessageBody__Text-sc-x">connect 8.8.8.8:27015</div>`;
    expect(extractForChatGuard(document)).toBeNull();
  });

  it("ignores commands in a composer / log region (contenteditable, role=log)", () => {
    document.body.innerHTML = `
      <div role="log"><span>connect 6.6.6.6:27015</span></div>
      <div contenteditable="true">connect 7.7.7.7:27015</div>`;
    expect(extractForChatGuard(document)).toBeNull();
  });

  it("password charset blocks console-command injection via ';'", () => {
    document.body.innerHTML = `
      <div class="Server"><span>connect 1.2.3.4:27015; password abc;disconnect</span></div>`;
    // ';disconnect' must NOT survive into the copied command.
    expect(extractForChatGuard(document)).toBe("connect 1.2.3.4:27015; password abc");
  });
});
import {
  extractConnectCommand,
  mountConnectCopy,
  CONNECT_TOAST_ID,
} from "../../src/content/room/connect-copy";

// FACEIT's room markup is not known exactly (the Data API does not expose the
// connection), so these tests cover the broad best-effort variants: steam://
// anchors, ready-made command text, and a bare ip:port in a field.

function mount(html: string): HTMLElement {
  const wrap = document.createElement("div");
  wrap.innerHTML = html.trim();
  const node = wrap.firstElementChild as HTMLElement;
  document.body.appendChild(node);
  return node;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("extractConnectCommand", () => {
  it("parses a steam://connect anchor with port", () => {
    mount(`<a href="steam://connect/1.2.3.4:27015">Join server</a>`);
    expect(extractConnectCommand(document)).toBe("connect 1.2.3.4:27015");
  });

  it("parses a steam://connect anchor with password", () => {
    mount(`<a href="steam://connect/1.2.3.4:27015/hunter2">Join</a>`);
    expect(extractConnectCommand(document)).toBe(
      "connect 1.2.3.4:27015; password hunter2",
    );
  });

  it("parses the steam://rungame variant with %20 encoding", () => {
    mount(
      `<a href="steam://rungame/730/76561202255233023/+connect%201.2.3.4:27015">Play</a>`,
    );
    expect(extractConnectCommand(document)).toBe("connect 1.2.3.4:27015");
  });

  it("normalizes a text command with password", () => {
    mount(`<div>Сервер готов: CONNECT 5.6.7.8:27016 ;  password s3cret</div>`);
    expect(extractConnectCommand(document)).toBe(
      "connect 5.6.7.8:27016; password s3cret",
    );
  });

  it("wraps a bare ip:port from an input into a connect command", () => {
    const input = mount(`<input>`) as HTMLInputElement;
    input.value = "9.8.7.6:27017";
    expect(extractConnectCommand(document)).toBe("connect 9.8.7.6:27017");
  });

  it("rejects an invalid IP octet (999.1.1.1)", () => {
    mount(`<div>connect 999.1.1.1:27015</div>`);
    expect(extractConnectCommand(document)).toBeNull();
  });

  it("returns null when the room has no connect info", () => {
    mount(`<div><p>Lobby chat</p><input value="nickname"></div>`);
    expect(extractConnectCommand(document)).toBeNull();
  });

  it("ignores content inside our own injections (marker attributes)", () => {
    mount(`<div data-prefire-connect-copy><span>connect 1.2.3.4:27015</span></div>`);
    mount(
      `<div data-prefire-replay-panel><a href="steam://connect/1.2.3.4:27015">x</a></div>`,
    );
    mount(`<div data-prefire-inline><code>9.8.7.6:27017</code></div>`);
    expect(extractConnectCommand(document)).toBeNull();
  });

  it("prefers a steam anchor over a text command", () => {
    mount(`<div>connect 5.6.7.8:27016</div>`);
    mount(`<a href="steam://connect/1.2.3.4:27015">Join</a>`);
    expect(extractConnectCommand(document)).toBe("connect 1.2.3.4:27015");
  });
});

describe("mountConnectCopy", () => {
  let handle: { destroy(): void } | null = null;
  let writeText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
  });

  afterEach(() => {
    handle?.destroy();
    handle = null;
    vi.useRealTimers();
  });

  it("copies the command once and shows the toast", async () => {
    const onCopied = vi.fn();
    handle = mountConnectCopy({
      toastTitle: "Скопировано",
      toastSub: "Вставьте в консоль",
      onCopied,
    });
    mount(`<div>connect 1.2.3.4:27015</div>`);

    await vi.advanceTimersByTimeAsync(2000);

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith("connect 1.2.3.4:27015");
    expect(onCopied).toHaveBeenCalledWith("connect 1.2.3.4:27015");

    const toast = document.getElementById(CONNECT_TOAST_ID);
    expect(toast).not.toBeNull();
    expect(toast?.shadowRoot?.textContent).toContain("connect 1.2.3.4:27015");
    expect(toast?.shadowRoot?.textContent).toContain("Скопировано");
    expect(toast?.shadowRoot?.textContent).toContain("Вставьте в консоль");
  });

  it("does not re-copy the same command on repeated mutations", async () => {
    handle = mountConnectCopy({ toastTitle: "T", toastSub: "S" });
    mount(`<div>connect 1.2.3.4:27015</div>`);
    await vi.advanceTimersByTimeAsync(2000);
    expect(writeText).toHaveBeenCalledTimes(1);

    mount(`<div>connect 1.2.3.4:27015</div>`);
    await vi.advanceTimersByTimeAsync(4000);
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it("copies a new unique command after the old one is gone", async () => {
    handle = mountConnectCopy({ toastTitle: "T", toastSub: "S" });
    const first = mount(`<div>connect 1.2.3.4:27015</div>`);
    await vi.advanceTimersByTimeAsync(2000);
    expect(writeText).toHaveBeenCalledTimes(1);

    first.remove();
    mount(`<div>connect 5.6.7.8:27016</div>`);
    await vi.advanceTimersByTimeAsync(2000);
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText).toHaveBeenLastCalledWith("connect 5.6.7.8:27016");
  });

  it("destroy() removes the toast and stops watching", async () => {
    handle = mountConnectCopy({ toastTitle: "T", toastSub: "S" });
    mount(`<div>connect 1.2.3.4:27015</div>`);
    await vi.advanceTimersByTimeAsync(2000);
    expect(document.getElementById(CONNECT_TOAST_ID)).not.toBeNull();

    handle.destroy();
    handle = null;
    expect(document.getElementById(CONNECT_TOAST_ID)).toBeNull();

    mount(`<div>connect 5.6.7.8:27016</div>`);
    await vi.advanceTimersByTimeAsync(4000);
    expect(writeText).toHaveBeenCalledTimes(1);
  });
});

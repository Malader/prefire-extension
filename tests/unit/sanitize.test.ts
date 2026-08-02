import { describe, it, expect } from "vitest";
import {
  escapeHtml,
  escapeAttr,
  escapeText,
  safeAvatarUrl,
} from "../../src/shared/sanitize";

describe("escapeHtml", () => {
  it("escapes & < > \" '", () => {
    expect(escapeHtml(`& < > " '`)).toBe(`&amp; &lt; &gt; &quot; &#39;`);
  });

  it("escapes a script-injection attempt", () => {
    expect(escapeHtml(`<img src=x onerror="alert('x')">`)).toBe(
      `&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;`,
    );
  });

  it("escapes ampersand first so entities are not double-broken", () => {
    expect(escapeHtml("a&lt;b")).toBe("a&amp;lt;b");
  });

  it("leaves safe text untouched", () => {
    expect(escapeHtml("PlayerName_123")).toBe("PlayerName_123");
  });

  it("escapeText is an alias of escapeHtml", () => {
    expect(escapeText(`& < > " '`)).toBe(escapeHtml(`& < > " '`));
  });
});

describe("escapeAttr", () => {
  it("escapes quotes, &, <, >", () => {
    expect(escapeAttr(`"&<>`)).toBe(`&quot;&amp;&lt;&gt;`);
  });

  it("escapes single quotes too", () => {
    expect(escapeAttr(`it's`)).toBe(`it&#39;s`);
  });

  it("neutralizes an attribute-breakout payload", () => {
    expect(escapeAttr(`x"><script>`)).toBe(`x&quot;&gt;&lt;script&gt;`);
  });
});

describe("safeAvatarUrl", () => {
  it("returns https URLs unchanged", () => {
    expect(safeAvatarUrl("https://cdn.faceit.com/a.jpg")).toBe(
      "https://cdn.faceit.com/a.jpg",
    );
  });

  it("returns http URLs unchanged", () => {
    expect(safeAvatarUrl("http://example.com/a.png")).toBe(
      "http://example.com/a.png",
    );
  });

  it("returns data:image URLs unchanged", () => {
    expect(safeAvatarUrl("data:image/png;base64,AAAA")).toBe(
      "data:image/png;base64,AAAA",
    );
  });

  it("trims surrounding whitespace on accepted URLs", () => {
    expect(safeAvatarUrl("  https://cdn/a.jpg  ")).toBe("https://cdn/a.jpg");
  });

  it("rejects javascript: URLs", () => {
    expect(safeAvatarUrl("javascript:alert(1)")).toBeNull();
  });

  it("rejects data:text/html URLs", () => {
    expect(safeAvatarUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
  });

  it("rejects file: URLs", () => {
    expect(safeAvatarUrl("file:///etc/passwd")).toBeNull();
  });

  it("rejects relative paths", () => {
    expect(safeAvatarUrl("/images/avatar.png")).toBeNull();
  });

  it("rejects empty string", () => {
    expect(safeAvatarUrl("")).toBeNull();
  });

  it("rejects null and undefined", () => {
    expect(safeAvatarUrl(null)).toBeNull();
    expect(safeAvatarUrl(undefined)).toBeNull();
  });

  it("accepts clean https URLs with query params", () => {
    expect(safeAvatarUrl("https://cdn.faceit.com/a.jpg?w=128&h=128")).toBe(
      "https://cdn.faceit.com/a.jpg?w=128&h=128",
    );
  });

  it("accepts base64 data:image with + / = characters", () => {
    expect(safeAvatarUrl("data:image/png;base64,AA+/Bw==")).toBe(
      "data:image/png;base64,AA+/Bw==",
    );
  });

  it("rejects a CSS url() breakout via single quote", () => {
    // The classic background-image:url('<here>') breakout.
    expect(
      safeAvatarUrl("https://x/a.jpg');background:url(//evil/c"),
    ).toBeNull();
  });

  it("rejects URLs containing quotes, parens or whitespace", () => {
    expect(safeAvatarUrl(`https://x/a".jpg`)).toBeNull();
    expect(safeAvatarUrl("https://x/a(1).jpg")).toBeNull();
    expect(safeAvatarUrl("https://x/a b.jpg")).toBeNull();
    expect(safeAvatarUrl("https://x/a\\b.jpg")).toBeNull();
  });
});

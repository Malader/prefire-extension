import { describe, it, expect } from "vitest";
import { normalizeBackendUrl } from "../../src/shared/url";

describe("normalizeBackendUrl", () => {
  it("accepts the default local http URL", () => {
    expect(normalizeBackendUrl("http://127.0.0.1:8000")).toBe(
      "http://127.0.0.1:8000",
    );
  });

  it("accepts https URLs", () => {
    expect(normalizeBackendUrl("https://api.example.com")).toBe(
      "https://api.example.com",
    );
  });

  it("trims surrounding whitespace", () => {
    expect(normalizeBackendUrl("  http://127.0.0.1:8000  ")).toBe(
      "http://127.0.0.1:8000",
    );
  });

  it("strips a trailing slash", () => {
    expect(normalizeBackendUrl("http://127.0.0.1:8000/")).toBe(
      "http://127.0.0.1:8000",
    );
  });

  it("preserves a meaningful base path", () => {
    expect(normalizeBackendUrl("https://example.com/api/")).toBe(
      "https://example.com/api",
    );
  });

  it("drops query and hash", () => {
    expect(normalizeBackendUrl("http://localhost:8000/?x=1#y")).toBe(
      "http://localhost:8000",
    );
  });

  it("rejects javascript: URLs", () => {
    expect(normalizeBackendUrl("javascript:alert(1)")).toBeNull();
  });

  it("rejects ftp: URLs", () => {
    expect(normalizeBackendUrl("ftp://example.com/file")).toBeNull();
  });

  it("rejects file: URLs", () => {
    expect(normalizeBackendUrl("file:///etc/passwd")).toBeNull();
  });

  it("rejects garbage / unparseable input", () => {
    expect(normalizeBackendUrl("not a url")).toBeNull();
    expect(normalizeBackendUrl("127.0.0.1:8000")).toBeNull();
  });

  it("rejects empty input", () => {
    expect(normalizeBackendUrl("")).toBeNull();
    expect(normalizeBackendUrl("   ")).toBeNull();
  });
});

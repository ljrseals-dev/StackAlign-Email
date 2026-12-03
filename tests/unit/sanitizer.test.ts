// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { sanitizeEmailHtml } from "../../packages/security/src/sanitizer";

describe("email sanitizer baseline", () => {
  it("removes script elements and event handlers", () => {
    const result = sanitizeEmailHtml('<p onclick="alert(1)">Hello</p><script>alert(1)</script>');
    expect(result).not.toContain("script");
    expect(result).not.toContain("onclick");
    expect(result).toContain("Hello");
  });
  it("removes SVG and image sources", () => {
    const result = sanitizeEmailHtml('<svg onload="alert(1)"><circle /></svg><img src="https://tracker.example/pixel">');
    expect(result).not.toContain("<svg");
    expect(result).not.toContain("tracker.example");
    expect(result).not.toContain("src=");
  });
});

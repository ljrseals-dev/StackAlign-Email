import { describe, expect, it } from "vitest";
import { validateHeaderValue } from "../../packages/security/src/headers";

describe("validateHeaderValue", () => {
  it("accepts ordinary values", () => {
    expect(validateHeaderValue("Subject", "Hello there")).toBe("Hello there");
  });
  it("rejects CRLF injection", () => {
    expect(() => validateHeaderValue("Subject", "hello\r\nBcc: x@example.com")).toThrow();
  });
  it("rejects NUL", () => {
    expect(() => validateHeaderValue("Subject", "hello\0world")).toThrow();
  });
});

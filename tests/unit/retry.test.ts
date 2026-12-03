import { describe, expect, it } from "vitest";
import { isRetryableStatus, retryDelayMs } from "../../packages/sync-engine/src/retry";

describe("retry policy", () => {
  it("uses bounded exponential backoff", () => {
    expect(retryDelayMs(0, () => 0.5)).toBe(30_000);
    expect(retryDelayMs(20, () => 0.5)).toBe(900_000);
  });
  it("classifies transient statuses", () => {
    expect(isRetryableStatus(429)).toBe(true);
    expect(isRetryableStatus(503)).toBe(true);
    expect(isRetryableStatus(400)).toBe(false);
  });
});

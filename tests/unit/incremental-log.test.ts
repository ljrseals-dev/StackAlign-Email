import { describe, expect, it } from "vitest";
import { IncrementalEmailLog } from "../../apps/mock-jmap-server/src/incremental";
import type { Email } from "../../packages/domain/src/models";

const email: Email = { id: "one", threadId: "t1", mailboxIds: { inbox: true }, keywords: {}, from: [], to: [], subject: "Test", receivedAt: new Date(0).toISOString() };

describe("mock incremental change log", () => {
  it("preserves legacy single-page behavior when maxChangesPerPage is zero", () => {
    const log = new IncrementalEmailLog();
    log.append({ type: "created", id: email.id, email });
    log.append({ type: "updated", id: email.id, email });
    const page = log.since("g0:s0");
    expect(page.created).toEqual(["one"]);
    expect(page.updated).toEqual(["one"]);
    expect(page.hasMoreChanges).toBe(false);
    expect(page.newState).toBe("g0:s2");
  });
  it("returns a provisional cursor and hasMoreChanges for intermediate pages", () => {
    const log = new IncrementalEmailLog(2);
    for (let i = 0; i < 5; i += 1) log.append({ type: "created", id: String(i), email: { ...email, id: String(i) } });
    const first = log.since("g0:s0");
    expect(first.newState).toBe("g0:s2");
    expect(first.hasMoreChanges).toBe(true);
    const second = log.since(first.newState);
    expect(second.newState).toBe("g0:s4");
    expect(second.hasMoreChanges).toBe(true);
    const third = log.since(second.newState);
    expect(third.newState).toBe("g0:s5");
    expect(third.hasMoreChanges).toBe(false);
  });
  it("rejects a state from a change-log generation that no longer exists", () => {
    const log = new IncrementalEmailLog();
    log.append({ type: "created", id: "one", email });
    log.reset();
    expect(() => log.since("g0:s1")).toThrow("cannotCalculateChanges");
  });
});

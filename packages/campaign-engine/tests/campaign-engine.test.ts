import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { captureConsent } from "../../audience-manager/src/consent";
import { deleteAudienceDatabaseForTests } from "../../audience-manager/src/database";
import type { ConsentCaptureContext } from "../../audience-manager/src/types";
import { assignVariant, splitAbTest } from "../src/ab-testing";
import { deleteCampaignDatabaseForTests } from "../src/database";
import { CampaignEngine } from "../src/engine";
import { nextRecipientLocalNineAm, validateSchedule } from "../src/scheduler";
import type { CampaignSend } from "../src/types";

const context: ConsentCaptureContext = { ip: "192.0.2.1", userAgent: "test-agent", source: "test-form", jurisdiction: "GDPR" };
const variantA = { id: "a", name: "A", contentDocumentId: "doc-a", weight: 1 };
const variantB = { id: "b", name: "B", contentDocumentId: "doc-b", weight: 1 };
let now = Date.now();
let accepted: CampaignSend[];
let engine: CampaignEngine;

beforeEach(async () => {
  now = Date.now();
  accepted = [];
  await deleteAudienceDatabaseForTests();
  await deleteCampaignDatabaseForTests();
  engine = new CampaignEngine({ enqueue: async (send) => { accepted.push(send); return { accepted: true }; } }, { now: () => now });
});
afterEach(async () => { await deleteAudienceDatabaseForTests(); await deleteCampaignDatabaseForTests(); });

async function compliantContact(email: string) {
  return captureConsent({ email, postalAddress: "10 Example Street, Boston, MA 02110", consentText: "I agree to receive marketing email." }, context, now);
}
async function createCampaign(contactIds: string[], extra: Partial<Parameters<typeof engine.create>[0]> = {}) {
  return engine.create({ id: "cmp-1", name: "Launch", recipientContactIds: contactIds, listUnsubscribeHeaderPresent: true, senderAuthenticated: true, sender: { fromName: "StackAlign Test", physicalAddress: "1 Sender Way, Boston, MA 02110" }, timezone: "America/New_York", rateLimitPerHour: 100, ...extra });
}

describe("campaign lifecycle and compliance", () => {
  it("rejects past schedules and invalid state transitions", async () => {
    await createCampaign([]);
    await expect(engine.schedule("cmp-1", now - 1)).rejects.toThrow(/future timestamp/);
    await expect(engine.pause("cmp-1")).rejects.toThrow(/Invalid campaign transition/);
    expect(() => validateSchedule(now, now)).toThrow();
  });

  it("rechecks compliance before scheduled -> sending and refuses non-compliant recipients", async () => {
    await createCampaign(["contact-without-consent"]);
    await engine.schedule("cmp-1", now + 1000);
    now += 1000;
    await expect(engine.dispatchDue("cmp-1")).rejects.toMatchObject({ code: "COMPLIANCE_BLOCKED" });
    expect((await engine.get("cmp-1"))?.status).toBe("scheduled");
    expect(accepted).toHaveLength(0);
  });

  it("scheduler worker dispatches due campaigns and ignores future schedules", async () => {
    const { contact } = await compliantContact("scheduler@example.test");
    await createCampaign([contact.id]);
    await engine.schedule("cmp-1", now + 60_000);
    expect(await engine.dispatchScheduledDue()).toHaveLength(0);
    now += 60_000;
    const results = await engine.dispatchScheduledDue();
    expect(results).toHaveLength(1);
    expect(results[0]?.campaign.status).toBe("sent");
    expect(accepted).toHaveLength(1);
  });

  it("dispatches each compliant recipient once using stable idempotency keys", async () => {
    const { contact } = await compliantContact("valid@example.test");
    await createCampaign([contact.id]);
    await engine.schedule("cmp-1", now + 1000);
    now += 1000;
    const result = await engine.dispatchDue("cmp-1");
    expect(result.accepted).toBe(1);
    expect(result.campaign.status).toBe("sent");
    expect(accepted).toHaveLength(1);
    expect(accepted[0]?.idempotencyKey).toBe(`stackalign-campaign:cmp-1:${contact.id}`);
    await expect(engine.dispatchDue("cmp-1")).rejects.toThrow(/Only scheduled campaigns/);
  });

  it("supports pause and compliance-checked resume of queued sends", async () => {
    const { contact } = await compliantContact("pause@example.test");
    let backendAccepts = false;
    const resumable = new CampaignEngine({ enqueue: async () => ({ accepted: backendAccepts }) }, { now: () => now });
    await resumable.create({ id: "cmp-pause", name: "Pause test", recipientContactIds: [contact.id], listUnsubscribeHeaderPresent: true, senderAuthenticated: true, sender: { fromName: "StackAlign Test", physicalAddress: "1 Sender Way, Boston, MA 02110" }, timezone: "UTC", rateLimitPerHour: 10 });
    await resumable.schedule("cmp-pause", now + 1);
    now += 1;
    await resumable.dispatchDue("cmp-pause");
    expect((await resumable.get("cmp-pause"))?.status).toBe("sending");
    expect((await resumable.pause("cmp-pause")).status).toBe("paused");
    backendAccepts = true;
    now += 1;
    expect((await resumable.resume("cmp-pause")).status).toBe("sent");
  });
  it("sends an A/B sample, selects a click winner, and sends the remainder once", async () => {
    const contacts = await Promise.all(Array.from({ length: 20 }, (_, index) => compliantContact(`ab-${index}@example.test`)));
    const ids = contacts.map(({ contact }) => contact.id);
    await createCampaign(ids, { variants: [variantA, variantB], abTest: { samplePercent: 50, seed: "fixed-seed", remainderSent: false } });
    await engine.schedule("cmp-1", now + 1);
    now += 1;
    const sampleResult = await engine.dispatchDue("cmp-1");
    expect(sampleResult.campaign.status).toBe("sending");
    const sampleCount = accepted.length;
    expect(sampleCount).toBeGreaterThan(0);
    expect(sampleCount).toBeLessThan(ids.length);
    await engine.selectAbTestWinner("cmp-1", { a: 12, b: 8 });
    const remainder = await engine.sendAbTestRemainder("cmp-1");
    expect(remainder.accepted).toBe(ids.length - sampleCount);
    expect((await engine.get("cmp-1"))?.status).toBe("sent");
    expect(accepted).toHaveLength(ids.length);
    await expect(engine.sendAbTestRemainder("cmp-1")).rejects.toThrow(/already been dispatched/);
  });

});

describe("A/B assignment and scheduling", () => {
  it("assigns variants deterministically for a fixed seed", () => {
    expect(assignVariant("contact-42", [variantA, variantB], "seed-1")).toEqual(assignVariant("contact-42", [variantA, variantB], "seed-1"));
    const split1 = splitAbTest(Array.from({ length: 100 }, (_, id) => ({ id: String(id) })), 20, "seed", (item) => item.id);
    const split2 = splitAbTest(Array.from({ length: 100 }, (_, id) => ({ id: String(id) })), 20, "seed", (item) => item.id);
    expect(split1).toEqual(split2);
    expect(split1.sample.length + split1.remainder.length).toBe(100);
  });

  it("resolves recipient-local 9am and validates the timezone", () => {
    const instant = Date.parse("2026-12-02T08:00:00.000Z");
    const next = nextRecipientLocalNineAm(instant, "America/New_York");
    expect(Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(new Date(next)))).toBe(9);
    expect(() => nextRecipientLocalNineAm(instant, "Not/A_Zone")).toThrow();
  });
});

describe("sender profile gate", () => {
  it("lets a consented contact without a postal address receive a campaign, and blocks when the sender profile is missing", async () => {
    const { contact } = await captureConsent({ email: "funnel@example.test", consentText: "I agree." }, context, now);
    await engine.create({ id: "cmp-nosender", name: "No sender", recipientContactIds: [contact.id], listUnsubscribeHeaderPresent: true, senderAuthenticated: true, timezone: "UTC", rateLimitPerHour: 10 });
    await engine.schedule("cmp-nosender", now + 1000);
    now += 1000;
    await expect(engine.dispatchDue("cmp-nosender")).rejects.toMatchObject({ code: "COMPLIANCE_BLOCKED" });
    await createCampaign([contact.id]);
    await engine.schedule("cmp-1", now + 1000);
    now += 1000;
    const result = await engine.dispatchDue("cmp-1");
    expect(result.accepted).toBe(1);
  });
});

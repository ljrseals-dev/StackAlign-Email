import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AudienceManager } from "../src/compliance";
import { captureConsent, withdrawConsent } from "../src/consent";
import { deleteAudienceDatabaseForTests, getAudienceDatabase } from "../src/database";
import { resolveSegment } from "../src/segments";
import { addBusinessDays, unsubscribeDeadline, unsubscribeLinkExpiresAt } from "../src/policies";
import type { CampaignComplianceRequest, ConsentCaptureContext, Segment } from "../src/types";

const context: ConsentCaptureContext = {
  ip: "203.0.113.42", userAgent: "StackAlign test browser", source: "landing-page:/newsletter",
  jurisdiction: "GDPR"
};
const campaign = (recipientContactIds: string[]): CampaignComplianceRequest => ({
  id: "campaign-1", recipientContactIds, listUnsubscribeHeaderPresent: true, senderAuthenticated: true, sender: { fromName: "StackAlign Test", physicalAddress: "1 Sender Way, Boston, MA 02110" }
});

beforeEach(async () => { await deleteAudienceDatabaseForTests(); });
afterEach(async () => { await deleteAudienceDatabaseForTests(); });

describe("AudienceManager compliance gate", () => {
  it("allows a contact with no postal address when the sender profile is complete", async () => {
    const { contact } = await captureConsent({ email: "noaddr@example.test", consentText: "I agree to receive email." }, context);
    const result = await new AudienceManager().canSend(campaign([contact.id]));
    expect(result.ok).toBe(true);
  });

  it("blocks a campaign whose sender has no physical address or from-name", async () => {
    const { contact } = await captureConsent({ email: "sender@example.test", consentText: "I agree to receive email." }, context);
    for (const sender of [undefined, { fromName: "A", physicalAddress: " " }, { fromName: "", physicalAddress: "1 St" }]) {
      const result = await new AudienceManager().canSend({ ...campaign([contact.id]), sender });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.blockers.map((b) => b.code).some((c) => c === "missing_sender_address" || c === "missing_sender_name")).toBe(true);
    }
  });

  it("rejects a contact without a consent record", async () => {
    const db = getAudienceDatabase();
    await db.contacts.add({ id: "c-no-consent", email: "no-consent@example.test", postalAddress: "1 Test Street", jurisdiction: "CAN_SPAM", status: "active", tags: [], createdAt: 1, updatedAt: 1 });
    const result = await new AudienceManager().canSend(campaign(["c-no-consent"]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.blockers.map((blocker) => blocker.code)).toContain("missing_consent");
  });

  it("accepts a fully compliant campaign and returns only the validated recipients", async () => {
    const exactText = "  I explicitly agree to receive StackAlign product updates.\n";
    const { contact, consent } = await captureConsent({ email: "ready@example.test", postalAddress: "12 Market Street, Boston, MA 02110", consentText: exactText }, context, 1_700_000_000_000);
    expect(consent).toMatchObject({ status: "granted", source: context.source, ip: context.ip, userAgent: context.userAgent, consentText: exactText });
    const result = await new AudienceManager().canSend(campaign([contact.id]));
    expect(result).toEqual({ ok: true, recipients: [contact], blockers: [] });
  });

  it("hard-blocks withdrawn consent and suppression entries", async () => {
    const { contact } = await captureConsent({ email: "withdraw@example.test", postalAddress: "2 Test Road", consentText: "I agree." }, context);
    await withdrawConsent(contact.id, context, Date.now() + 1000);
    const result = await new AudienceManager().canSend(campaign([contact.id]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.blockers.map((blocker) => blocker.code)).toEqual(expect.arrayContaining(["contact_suppressed", "contact_unsubscribed"]));
  });

  it("rejects an empty audience", async () => {
    const result = await new AudienceManager().canSend(campaign([]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.blockers.map((blocker) => blocker.code)).toContain("empty_audience");
  });

  it("requires List-Unsubscribe and authenticated sender even with valid contacts", async () => {
    const { contact } = await captureConsent({ email: "headers@example.test", postalAddress: "3 Test Road", consentText: "I agree." }, context);
    const result = await new AudienceManager().canSend({ ...campaign([contact.id]), listUnsubscribeHeaderPresent: false, senderAuthenticated: false });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.blockers.map((blocker) => blocker.code)).toEqual(expect.arrayContaining(["missing_list_unsubscribe", "sender_not_authenticated"]));
  });
});

describe("segment resolution", () => {
  it("uses indexed filters and resolves all/any segment predicates", async () => {
    const a = await captureConsent({ email: "alice@example.test", postalAddress: "A Street", consentText: "yes", tags: ["customer"] }, context, 100);
    const b = await captureConsent({ email: "bob@example.test", postalAddress: "B Street", consentText: "yes", tags: ["customer"] }, { ...context, jurisdiction: "CCPA" }, 200);
    const db = getAudienceDatabase();
    const segment: Segment = { id: "s1", name: "GDPR customers", filters: [{ field: "jurisdiction", operator: "equals", value: "GDPR" }, { field: "tag", operator: "contains", value: "customer" }], match: "all", createdAt: 1, updatedAt: 1 };
    await db.segments.add(segment);
    expect((await resolveSegment(segment)).map((contact) => contact.id)).toEqual([a.contact.id]);
    expect((await resolveSegment({ ...segment, match: "any" })).map((contact) => contact.id).sort()).toEqual([a.contact.id, b.contact.id].sort());
  });
});

describe("jurisdiction unsubscribe policy", () => {
  it("calculates CAN-SPAM ten business days and GDPR immediate processing", () => {
    const friday = new Date("2026-12-04T12:00:00.000Z");
    expect(unsubscribeDeadline("CAN_SPAM", friday).toISOString()).toBe("2026-12-18T12:00:00.000Z");
    expect(unsubscribeDeadline("GDPR", friday).toISOString()).toBe(friday.toISOString());
    expect(addBusinessDays(friday, 1).getDay()).toBe(1);
  });

  it("keeps the CASL unsubscribe mechanism valid for sixty days", () => {
    const sent = new Date("2026-12-01T00:00:00.000Z");
    expect(unsubscribeLinkExpiresAt("CASL", sent)?.toISOString()).toBe("2027-01-30T00:00:00.000Z");
    expect(unsubscribeLinkExpiresAt("GDPR", sent)).toBeNull();
  });
});

import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { InternalMarketingSendBridge } from "../src/bridge";
import { deleteMarketingOutboxDatabaseForTests, getMarketingOutboxDatabase } from "../src/database";
import type { CampaignSend } from "@stackalign/campaign-engine";

const send: CampaignSend = {
  id: "campaign-a:contact-a", campaignId: "campaign-a", recipientContactId: "contact-a",
  recipientEmail: "contact@example.test", variantId: "variant-a",
  idempotencyKey: "stackalign-campaign:campaign-a:contact-a", status: "queued", createdAt: 1
};
beforeEach(async () => deleteMarketingOutboxDatabaseForTests());
afterEach(async () => deleteMarketingOutboxDatabaseForTests());

describe("internal marketing send bridge", () => {
  it("durably queues jobs and deduplicates the same idempotency key", async () => {
    const bridge = new InternalMarketingSendBridge({ submitCampaignMessage: async () => ({ accepted: true }) }, () => 100);
    expect(await bridge.enqueue(send)).toMatchObject({ accepted: true, externalJobId: send.id });
    expect(await bridge.enqueue(send)).toMatchObject({ accepted: true, externalJobId: send.id });
    expect(await getMarketingOutboxDatabase().marketingOutbox.count()).toBe(1);
  });

  it("drains jobs through the mail-server submission port and retries failures", async () => {
    let attempts = 0;
    const bridge = new InternalMarketingSendBridge({ submitCampaignMessage: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("temporary outage");
      return { accepted: true, submissionId: "server-submission-1" };
    } }, () => 1_000 + attempts * 1_000);
    await bridge.enqueue(send);
    expect(await bridge.drain()).toMatchObject({ submitted: 0, failed: 1, pending: 1 });
    expect(await bridge.drain()).toMatchObject({ submitted: 1, failed: 0, pending: 0 });
    expect((await getMarketingOutboxDatabase().marketingOutbox.get(send.id))?.status).toBe("submitted");
  });
});

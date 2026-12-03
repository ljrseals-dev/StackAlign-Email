import { DexieEventStore, StoreEventSink } from "@stackalign/analytics";
import { CampaignEngine } from "@stackalign/campaign-engine";
import type { CampaignSend } from "@stackalign/campaign-engine/types";
import { AutomationRuntime, DexieAutomationStore, createAudienceContactPorts, createGatedEmailPort, createWebhookPort } from "@stackalign/marketing-automation";
import { InternalMarketingSendBridge, type MailServerSubmissionPort } from "@stackalign/marketing-send-bridge";

/**
 * Wiring for Marketing Studio inside the browser workspace. Imported ONLY by the lazy marketing views, so none of this reaches the mail bundle.
 *
 * No concrete mail-server submission service exists in this repository. The bridge therefore persists every send to the durable
 * marketing outbox and never drains it from here; a deployment connects a real `MailServerSubmissionPort` server-side.
 */
export class SubmissionNotConnectedError extends Error { constructor() { super("No mail-server submission service is connected"); this.name = "SubmissionNotConnectedError"; } }
export const submissionPort: MailServerSubmissionPort = { async submitCampaignMessage() { throw new SubmissionNotConnectedError(); } };

export const events = new DexieEventStore();
export const eventSink = new StoreEventSink(events);
export const sendBridge = new InternalMarketingSendBridge(submissionPort);
export const campaignEngine = new CampaignEngine(sendBridge);
export const automationStore = new DexieAutomationStore();

// Compliance attestations made by the workspace operator. Both default to false, which blocks sending at the gate.
export interface SendAttestations { senderAuthenticated: boolean; listUnsubscribeHeader: boolean }
const KEY = "stackalign.sendAttestations";
const listeners = new Set<() => void>();
let attestations: SendAttestations = { senderAuthenticated: false, listUnsubscribeHeader: false };
try { const raw = localStorage.getItem(KEY); if (raw) attestations = { ...attestations, ...JSON.parse(raw) }; } catch { /* storage unavailable: defaults stand */ }
export const getAttestations = () => attestations;
export function setAttestations(next: SendAttestations): void {
  attestations = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* per-device convenience only */ }
  listeners.forEach((l) => l());
}
export function subscribeAttestations(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

export const automationRuntime = new AutomationRuntime(automationStore, {
  ...createAudienceContactPorts(),
  sendEmail: createGatedEmailPort({
    senderAuthenticated: () => attestations.senderAuthenticated,
    listUnsubscribeHeaderPresent: attestations.listUnsubscribeHeader,
    outbox: {
      async enqueue(job) {
        const send: CampaignSend = { id: job.id, campaignId: `automation:${job.templateId}`, recipientContactId: job.contactId, recipientEmail: job.email, variantId: null, idempotencyKey: job.idempotencyKey, status: "queued", createdAt: Date.now() };
        return sendBridge.enqueue(send);
      },
    },
  }),
  callWebhook: createWebhookPort(),
});

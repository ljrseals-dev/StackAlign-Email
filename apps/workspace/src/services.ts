import { DexieEventStore, StoreEventSink } from "@stackalign/analytics";
import { CampaignEngine } from "@stackalign/campaign-engine";
import type { CampaignSend } from "@stackalign/campaign-engine/types";
import { AutomationRuntime, DexieAutomationStore, createAudienceContactPorts, createGatedEmailPort, createWebhookPort } from "@stackalign/marketing-automation";
import { InternalMarketingSendBridge, type MailServerSubmissionPort } from "@stackalign/marketing-send-bridge";
import { HttpSubmissionPort } from "@stackalign/mail-submission/client";
import { captureConsent, getAudienceDatabase, withdrawConsent } from "@stackalign/audience-manager";
import { getCampaignDatabase } from "@stackalign/campaign-engine/database";
import { loadPageDocument, renderEmail } from "@stackalign/page-editor";
import { withSubmissionAnalytics } from "@stackalign/analytics";

/**
 * Wiring for Marketing Studio inside the browser workspace. Imported ONLY by the lazy marketing views, so none of this reaches the mail bundle.
 *
 * No concrete mail-server submission service exists in this repository. The bridge therefore persists every send to the durable
 * marketing outbox and never drains it from here; a deployment connects a real `MailServerSubmissionPort` server-side.
 */
export class SubmissionNotConnectedError extends Error { constructor() { super("No mail-server submission service is connected"); this.name = "SubmissionNotConnectedError"; } }
let connected: MailServerSubmissionPort | undefined;
const escapeHtml = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Renders one recipient's message: the campaign variant's email document plus the legally required sender footer. */
async function renderCampaignMessage(send: CampaignSend) {
  const campaign = await getCampaignDatabase().campaigns.get(send.campaignId);
  const templateId = campaign ? (campaign.variants.find((v) => v.id === send.variantId) ?? campaign.variants[0])?.contentDocumentId : send.campaignId.replace(/^automation:/, "");
  const doc = templateId ? await loadPageDocument(templateId) : undefined;
  if (!doc) throw new Error(`Email content "${templateId ?? "?"}" was not found in the email editor. Save a document there and select it on the campaign.`);
  const sender = getSender();
  if (!sender.fromName.trim() || !sender.physicalAddress.trim()) throw new Error("Sender name and physical address are required to deliver.");
  const footer = `<p style="font-size:12px;color:#555;text-align:center;margin:16px">${escapeHtml(sender.fromName)} · ${escapeHtml(sender.physicalAddress)}<br><a href="{{unsubscribe_url}}">Unsubscribe</a></p>`;
  const html = renderEmail(doc).replace(/<\/body>/i, `${footer}</body>`);
  const subject = campaign?.subject?.trim() || doc.title;
  return { subject, html, text: `${doc.title}\n\n${sender.fromName}, ${sender.physicalAddress}\nUnsubscribe: {{unsubscribe_url}}`, fromName: sender.fromName };
}

export const submissionPort: MailServerSubmissionPort = {
  async submitCampaignMessage(send, key) {
    if (!connected) throw new SubmissionNotConnectedError();
    return connected.submitCampaignMessage(send, key);
  }
};
export interface DeliveryConnection { baseUrl: string; token: string }
let httpPort: HttpSubmissionPort | undefined;
/** The token is kept in memory only; it is never written to browser storage. */
export function connectDelivery(c: DeliveryConnection): void {
  httpPort = new HttpSubmissionPort({ baseUrl: c.baseUrl.trim(), token: c.token, render: renderCampaignMessage });
  connected = withSubmissionAnalytics(httpPort, eventSink);
}
/** Sign in to the StackAlign server that serves this workspace (same origin). The session cookie is HttpOnly; only the CSRF token is held in memory. */
export async function signInDelivery(username: string, password: string): Promise<void> {
  const res = await fetch("/auth/login", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password }) });
  const body = (await res.json().catch(() => ({}))) as { csrfToken?: string; error?: string };
  if (!res.ok || !body.csrfToken) throw new Error(body.error ?? `Sign-in failed (${res.status})`);
  httpPort = new HttpSubmissionPort({ baseUrl: location.origin, csrfToken: body.csrfToken, render: renderCampaignMessage });
  connected = withSubmissionAnalytics(httpPort, eventSink);
}

const OPTIN_KEY = "stackalign.optinCursor";
/** Imports public sign-ups captured by the server, storing a ConsentRecord with the server-observed IP and user agent. */
export async function importPublicOptIns(): Promise<number> {
  if (!httpPort) throw new SubmissionNotConnectedError();
  let cursor = 0; try { cursor = Number(localStorage.getItem(OPTIN_KEY) ?? 0) || 0; } catch { /* from the start */ }
  const records = await httpPort.fetchOptIns(cursor);
  for (const r of records) {
    await captureConsent({ email: r.email, consentText: r.consentText }, { ip: r.ip, userAgent: r.userAgent, source: r.source, jurisdiction: "CAN_SPAM" }, r.at);
    cursor = Math.max(cursor, r.at);
  }
  try { localStorage.setItem(OPTIN_KEY, String(cursor)); } catch { /* re-import is idempotent per contact */ }
  return records.length;
}
export function disconnectDelivery(): void { httpPort = undefined; connected = undefined; }
export const isDeliveryConnected = () => connected !== undefined;

const UNSUB_KEY = "stackalign.unsubscribeCursor";
/** Drains the outbox through the submission service, then applies any one-click unsubscribes it recorded. */
export async function deliverQueued(): Promise<{ submitted: number; failed: number; pending: number; unsubscribed: number }> {
  if (!httpPort) throw new SubmissionNotConnectedError();
  const result = await sendBridge.drain();
  let cursor = 0; try { cursor = Number(localStorage.getItem(UNSUB_KEY) ?? 0) || 0; } catch { /* start from the beginning */ }
  const records = await httpPort.fetchUnsubscribes(cursor);
  let unsubscribed = 0;
  for (const r of records) {
    const contact = await getAudienceDatabase().contacts.where("email").equals(r.email).first();
    if (contact && contact.status !== "unsubscribed") {
      await withdrawConsent(contact.id, { ip: "unknown", userAgent: "list-unsubscribe-one-click", source: `unsubscribe:${r.campaignId}`, jurisdiction: "CAN_SPAM" });
      unsubscribed += 1;
    }
    cursor = Math.max(cursor, r.at);
  }
  try { localStorage.setItem(UNSUB_KEY, String(cursor)); } catch { /* cursor is a convenience; re-applying is idempotent */ }
  return { ...result, unsubscribed };
}

export const events = new DexieEventStore();
export const eventSink = new StoreEventSink(events);
export const sendBridge = new InternalMarketingSendBridge(submissionPort);
export const campaignEngine = new CampaignEngine(sendBridge);
export const automationStore = new DexieAutomationStore();

// Compliance attestations made by the workspace operator. Both default to false, which blocks sending at the gate.
export interface SendAttestations { senderAuthenticated: boolean; listUnsubscribeHeader: boolean; fromName: string; physicalAddress: string }
const KEY = "stackalign.sendAttestations";
const listeners = new Set<() => void>();
let attestations: SendAttestations = { senderAuthenticated: false, listUnsubscribeHeader: false, fromName: "", physicalAddress: "" };
try { const raw = localStorage.getItem(KEY); if (raw) attestations = { ...attestations, ...JSON.parse(raw) }; } catch { /* storage unavailable: defaults stand */ }
export const getAttestations = () => attestations;
export const getSender = () => ({ fromName: attestations.fromName, physicalAddress: attestations.physicalAddress });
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
    sender: getSender,
    outbox: {
      async enqueue(job) {
        const send: CampaignSend = { id: job.id, campaignId: `automation:${job.templateId}`, recipientContactId: job.contactId, recipientEmail: job.email, variantId: null, idempotencyKey: job.idempotencyKey, status: "queued", createdAt: Date.now() };
        return sendBridge.enqueue(send);
      },
    },
  }),
  callWebhook: createWebhookPort(),
});

import { getAudienceDatabase } from "@stackalign/audience-manager/database";
import type { SenderProfile } from "@stackalign/audience-manager/types";
import { AudienceManager } from "@stackalign/audience-manager/compliance";
import type { AutomationPorts, ContactSnapshot } from "./types";

/** Contact + tag operations backed by the audience database. */
export function createAudienceContactPorts(): Pick<AutomationPorts, "getContact" | "addTag" | "removeTag"> {
  return {
    async getContact(id: string): Promise<ContactSnapshot | undefined> {
      const c = await getAudienceDatabase().contacts.get(id);
      return c && { id: c.id, status: c.status, tags: c.tags };
    },
    async addTag(id, tag) { const db = getAudienceDatabase(); await db.transaction("rw", db.contacts, async () => { const c = await db.contacts.get(id); if (c && !c.tags.includes(tag)) await db.contacts.put({ ...c, tags: [...c.tags, tag], updatedAt: Date.now() }); }); },
    async removeTag(id, tag) { const db = getAudienceDatabase(); await db.transaction("rw", db.contacts, async () => { const c = await db.contacts.get(id); if (c?.tags.includes(tag)) await db.contacts.put({ ...c, tags: c.tags.filter((t) => t !== tag), updatedAt: Date.now() }); }); },
  };
}

const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal)$/i;
export function isPublicHttpsUrl(value: string): boolean {
  let u: URL; try { u = new URL(value); } catch { return false; }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  const h = u.hostname.replace(/^\[|\]$/g, "");
  if (PRIVATE_HOST.test(h)) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split(".").map(Number) as [number, number];
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return false;
  }
  if (h.includes(":")) return false; // IPv6 literals are refused outright.
  return true;
}

/** Outbound webhook: HTTPS only, no private/loopback targets, no redirects, bounded time, stable Idempotency-Key. Run in a trusted server process. */
export function createWebhookPort(options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}): AutomationPorts["callWebhook"] {
  const fetcher = options.fetchImpl ?? fetch;
  return async ({ url, method, body, idempotencyKey }) => {
    if (!isPublicHttpsUrl(url)) throw new Error("Webhook target must be a public HTTPS URL");
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
    try {
      const res = await fetcher(url, { method, redirect: "error", signal: controller.signal, headers: { "content-type": "application/json", "idempotency-key": idempotencyKey }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`Webhook responded ${res.status}`);
    } finally { clearTimeout(timer); }
  };
}

export interface AutomationOutboxJob { id: string; idempotencyKey: string; contactId: string; email: string; templateId: string; subject?: string; runId: string }

/**
 * Automated email goes through the same gate as campaigns: AudienceManager.canSend() must pass for this contact
 * (consent record, not suppressed, sender address, unsubscribe header, authenticated sender) before a job is persisted to the outbox.
 * `senderAuthenticated` is supplied by configuration, never assumed.
 */
export function createGatedEmailPort(options: {
  outbox: { enqueue(job: AutomationOutboxJob): Promise<{ accepted: boolean }> };
  senderAuthenticated: () => boolean;
  listUnsubscribeHeaderPresent?: boolean;
  /** Sender identity for the gate. Supplied by configuration; when it is absent every automated email is blocked. */
  sender?: () => SenderProfile | undefined;
  audience?: AudienceManager;
}): AutomationPorts["sendEmail"] {
  const audience = options.audience ?? new AudienceManager();
  return async (args) => {
    const gate = await audience.canSend({ id: `automation:${args.runId}`, recipientContactIds: [args.contactId], listUnsubscribeHeaderPresent: options.listUnsubscribeHeaderPresent ?? true, senderAuthenticated: options.senderAuthenticated(), sender: options.sender?.() });
    if (!gate.ok) return { status: "blocked", blockers: gate.blockers.map((b) => b.message) };
    const recipient = gate.recipients[0]!;
    const result = await options.outbox.enqueue({ id: args.idempotencyKey, idempotencyKey: args.idempotencyKey, contactId: recipient.id, email: recipient.email, templateId: args.templateId, subject: args.subject, runId: args.runId });
    if (!result.accepted) throw new Error("Outbox did not accept the automated email");
    return { status: "sent" };
  };
}

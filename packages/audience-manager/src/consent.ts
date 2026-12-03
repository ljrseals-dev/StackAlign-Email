import { getAudienceDatabase } from "./database";
import type { ConsentCaptureContext, ConsentCaptureInput, ConsentRecord, Contact } from "./types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const nonEmpty = (value: string, field: string): string => {
  const normalized = value.trim();
  if (!normalized) throw new TypeError(`${field} is required`);
  return normalized;
};

/**
 * Persist the contact and the exact affirmative consent evidence atomically.
 * IP and user-agent must be supplied by a trusted server/request boundary.
 */
export async function captureConsent(
  input: ConsentCaptureInput,
  context: ConsentCaptureContext,
  now = Date.now()
): Promise<{ contact: Contact; consent: ConsentRecord }> {
  const email = nonEmpty(input.email, "Email").toLowerCase();
  if (!EMAIL_RE.test(email)) throw new TypeError("A valid email address is required");
  if (!input.consentText.trim()) throw new TypeError("Consent text is required");
  const consentText = input.consentText;
  const ip = nonEmpty(context.ip, "Trusted request IP");
  const userAgent = nonEmpty(context.userAgent, "User agent");
  const source = nonEmpty(context.source, "Consent source");

  const db = getAudienceDatabase();
  const existing = await db.contacts.where("email").equals(email).first();
  const contact: Contact = {
    id: existing?.id ?? crypto.randomUUID(),
    email,
    firstName: input.firstName?.trim() || undefined,
    lastName: input.lastName?.trim() || undefined,
    postalAddress: input.postalAddress?.trim() || undefined,
    jurisdiction: context.jurisdiction,
    status: "active",
    tags: [...new Set([...(existing?.tags ?? []), ...(input.tags ?? [])])],
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
  const consent: ConsentRecord = {
    id: crypto.randomUUID(),
    contactId: contact.id,
    purpose: "email_marketing",
    status: "granted",
    timestamp: now,
    source,
    ip,
    userAgent,
    consentText,
    jurisdiction: context.jurisdiction
  };

  await db.transaction("rw", db.contacts, db.consentRecords, async () => {
    await db.contacts.put(contact);
    await db.consentRecords.add(consent);
  });
  return { contact, consent };
}

export async function withdrawConsent(contactId: string, context: Pick<ConsentCaptureContext, "ip" | "userAgent" | "source" | "jurisdiction">, now = Date.now()): Promise<ConsentRecord> {
  const db = getAudienceDatabase();
  const contact = await db.contacts.get(contactId);
  if (!contact) throw new Error(`Contact not found: ${contactId}`);
  const record: ConsentRecord = {
    id: crypto.randomUUID(), contactId, purpose: "email_marketing", status: "withdrawn",
    timestamp: now, source: nonEmpty(context.source, "Consent source"),
    ip: nonEmpty(context.ip, "Trusted request IP"), userAgent: nonEmpty(context.userAgent, "User agent"),
    consentText: "Consent withdrawn", jurisdiction: contact.jurisdiction
  };
  await db.transaction("rw", db.contacts, db.consentRecords, db.suppression, async () => {
    await db.consentRecords.add(record);
    await db.contacts.put({ ...contact, status: "unsubscribed", updatedAt: now });
    await db.suppression.put({ id: crypto.randomUUID(), email: contact.email, contactId, reason: "unsubscribe", createdAt: now, source: context.source });
  });
  return record;
}

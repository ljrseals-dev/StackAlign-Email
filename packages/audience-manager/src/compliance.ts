import { getAudienceDatabase } from "./database";
import type { CampaignComplianceRequest, ComplianceBlocker, ComplianceResult, Contact, ConsentRecord } from "./types";

function validConsent(record: ConsentRecord | undefined, contact: Contact): record is ConsentRecord {
  return !!record && record.contactId === contact.id && record.purpose === "email_marketing" &&
    record.jurisdiction === contact.jurisdiction && record.status === "granted" && Number.isFinite(record.timestamp) && record.timestamp > 0 && record.timestamp <= Date.now() &&
    !!record.source.trim() && !!record.ip.trim() && !!record.userAgent.trim() && !!record.consentText.trim();
}

/** Mandatory pre-send gate. A caller must treat every blocker as a hard stop. */
export class AudienceManager {
  async canSend(campaign: CampaignComplianceRequest): Promise<ComplianceResult> {
    const db = getAudienceDatabase();
    const blockers: ComplianceBlocker[] = [];
    if (campaign.recipientContactIds.length === 0) blockers.push({ code: "empty_audience", message: "A campaign must resolve at least one recipient." });
    if (!campaign.listUnsubscribeHeaderPresent) blockers.push({ code: "missing_list_unsubscribe", message: "List-Unsubscribe header is required." });
    if (!campaign.senderAuthenticated) blockers.push({ code: "sender_not_authenticated", message: "The sender domain must be authenticated before sending." });

    if (!campaign.sender?.fromName?.trim()) blockers.push({ code: "missing_sender_name", message: "The sender's from-name is required." });
    if (!campaign.sender?.physicalAddress?.trim()) blockers.push({ code: "missing_sender_address", message: "The sender's physical postal address is required (CAN-SPAM)." });

    const recipients: Contact[] = [];
    for (const contactId of [...new Set(campaign.recipientContactIds)]) {
      const contact = await db.contacts.get(contactId);
      if (!contact) {
        blockers.push({ code: "contact_not_found", message: "The recipient does not exist.", contactId });
        continue;
      }
      const email = contact.email.toLowerCase();
      const [suppression, records] = await Promise.all([
        db.suppression.where("email").equals(email).first(),
        db.consentRecords.where("contactId").equals(contactId).filter((record) => record.purpose === "email_marketing").toArray()
      ]);
      if (suppression) blockers.push({ code: "contact_suppressed", message: `Recipient is suppressed (${suppression.reason}).`, contactId, email });
      if (contact.status === "unsubscribed") blockers.push({ code: "contact_unsubscribed", message: "Recipient has unsubscribed.", contactId, email });
      else if (contact.status !== "active") blockers.push({ code: "contact_not_active", message: `Recipient status is ${contact.status}; only active contacts may receive campaigns.`, contactId, email });
      const latest = records.sort((a, b) => b.timestamp - a.timestamp)[0];
      if (!latest) blockers.push({ code: "missing_consent", message: "No marketing consent record exists.", contactId, email });
      else if (!validConsent(latest, contact)) blockers.push({ code: "invalid_consent_record", message: "The latest consent evidence is incomplete or withdrawn.", contactId, email });
      if (!suppression && contact.status === "active" && validConsent(latest, contact)) recipients.push(contact);
    }
    return blockers.length ? { ok: false, recipients: [], blockers } : { ok: true, recipients, blockers: [] };
  }
}

/** Named alias used by campaign scheduling code; both names share one gate implementation. */
export class ComplianceGate extends AudienceManager {}

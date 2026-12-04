export type Jurisdiction = "GDPR" | "CCPA" | "CAN_SPAM" | "CASL";
export type ContactStatus = "active" | "unsubscribed" | "bounced" | "complained";
export type ConsentStatus = "granted" | "withdrawn";
export type ConsentPurpose = "email_marketing";

export interface Contact {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  postalAddress?: string;
  jurisdiction: Jurisdiction;
  status: ContactStatus;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface Tag {
  id: string;
  name: string;
  color?: string;
  createdAt: number;
}

export type SegmentFilter =
  | { field: "status"; operator: "equals"; value: ContactStatus }
  | { field: "jurisdiction"; operator: "equals"; value: Jurisdiction }
  | { field: "tag"; operator: "contains"; value: string }
  | { field: "createdAt"; operator: "before" | "after"; value: number }
  | { field: "email"; operator: "contains"; value: string };

export interface Segment {
  id: string;
  name: string;
  filters: SegmentFilter[];
  match: "all" | "any";
  createdAt: number;
  updatedAt: number;
}

export interface ConsentRecord {
  id: string;
  contactId: string;
  purpose: ConsentPurpose;
  status: ConsentStatus;
  timestamp: number;
  source: string;
  ip: string;
  userAgent: string;
  consentText: string;
  jurisdiction: Jurisdiction;
}

export interface SuppressionEntry {
  id: string;
  email: string;
  contactId?: string;
  reason: "unsubscribe" | "bounce" | "complaint" | "manual" | "legal";
  createdAt: number;
  source: string;
}

export interface ConsentCaptureContext {
  /** Must be populated by the trusted request boundary, not inferred from a browser form field. */
  ip: string;
  userAgent: string;
  source: string;
  jurisdiction: Jurisdiction;
}

export interface ConsentCaptureInput {
  email: string;
  firstName?: string;
  lastName?: string;
  postalAddress?: string;
  consentText: string;
  tags?: string[];
}

/** The party sending the campaign. CAN-SPAM requires the sender's valid physical postal address in every commercial message. */
export interface SenderProfile {
  fromName: string;
  physicalAddress: string;
}

export interface CampaignComplianceRequest {
  id: string;
  recipientContactIds: string[];
  listUnsubscribeHeaderPresent: boolean;
  senderAuthenticated: boolean;
  sender?: SenderProfile;
}

export type ComplianceBlockerCode =
  | "empty_audience"
  | "missing_list_unsubscribe"
  | "sender_not_authenticated"
  | "contact_not_found"
  | "contact_suppressed"
  | "contact_unsubscribed"
  | "contact_not_active"
  | "missing_consent"
  | "invalid_consent_record"
  | "missing_sender_name"
  | "missing_sender_address";

export interface ComplianceBlocker {
  code: ComplianceBlockerCode;
  message: string;
  contactId?: string;
  email?: string;
}

export type ComplianceResult =
  | { ok: true; recipients: Contact[]; blockers: [] }
  | { ok: false; recipients: []; blockers: ComplianceBlocker[] };

export interface JurisdictionPolicy {
  unsubscribeProcessing: "immediate" | "within_business_days";
  unsubscribeProcessingBusinessDays: number;
  unsubscribeLinkValidityDays: number;
  objectionProcessing: "immediate" | "within_business_days";
  optInRequiredByPolicy: boolean;
}

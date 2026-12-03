import type { Jurisdiction, JurisdictionPolicy } from "./types";

/** Product policy is intentionally stricter than the minimum opt-in rules in some jurisdictions. */
export const JURISDICTION_POLICIES: Record<Jurisdiction, JurisdictionPolicy> = {
  GDPR: { unsubscribeProcessing: "immediate", unsubscribeProcessingBusinessDays: 0, unsubscribeLinkValidityDays: 0, objectionProcessing: "immediate", optInRequiredByPolicy: true },
  CCPA: { unsubscribeProcessing: "within_business_days", unsubscribeProcessingBusinessDays: 15, unsubscribeLinkValidityDays: 0, objectionProcessing: "within_business_days", optInRequiredByPolicy: true },
  CAN_SPAM: { unsubscribeProcessing: "within_business_days", unsubscribeProcessingBusinessDays: 10, unsubscribeLinkValidityDays: 0, objectionProcessing: "within_business_days", optInRequiredByPolicy: true },
  CASL: { unsubscribeProcessing: "immediate", unsubscribeProcessingBusinessDays: 0, unsubscribeLinkValidityDays: 60, objectionProcessing: "immediate", optInRequiredByPolicy: true }
};

export function addBusinessDays(from: Date, days: number): Date {
  const result = new Date(from);
  let remaining = Math.max(0, Math.floor(days));
  while (remaining > 0) {
    result.setDate(result.getDate() + 1);
    const day = result.getDay();
    if (day !== 0 && day !== 6) remaining -= 1;
  }
  return result;
}

export function unsubscribeDeadline(jurisdiction: Jurisdiction, requestedAt: Date): Date {
  const policy = JURISDICTION_POLICIES[jurisdiction];
  return policy.unsubscribeProcessing === "immediate"
    ? new Date(requestedAt)
    : addBusinessDays(requestedAt, policy.unsubscribeProcessingBusinessDays);
}

export function unsubscribeLinkExpiresAt(jurisdiction: Jurisdiction, sentAt: Date): Date | null {
  const days = JURISDICTION_POLICIES[jurisdiction].unsubscribeLinkValidityDays;
  return days > 0 ? new Date(sentAt.getTime() + days * 86_400_000) : null;
}

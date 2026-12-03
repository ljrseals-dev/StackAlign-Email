import type { MarketingEvent } from "./types";

export type AttributionModel = "last-touch" | "first-touch";
export const DEFAULT_CONVERSION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface Attribution {
  conversionId: string;
  model: AttributionModel;
  campaignId?: string;
  variantId?: string;
  touchEventId?: string;
  /** Why no campaign was credited. */
  unattributedReason?: "no-contact" | "no-touch-in-window";
}

export interface AttributionOptions { model?: AttributionModel; windowMs?: number }

/**
 * Credits a conversion to a campaign touch. Only deliberate clicks are touches: opens are unreliable (Apple MPP) and never attribute.
 * A touch must be from the same contact, at or before the conversion, and inside the conversion window.
 */
export function attributeConversion(conversion: MarketingEvent, events: MarketingEvent[], options: AttributionOptions = {}): Attribution {
  const model = options.model ?? "last-touch";
  const windowMs = options.windowMs ?? DEFAULT_CONVERSION_WINDOW_MS;
  if (conversion.kind !== "checkout_completed") throw new Error("Only checkout_completed events are conversions");
  const base = { conversionId: conversion.id, model };
  if (!conversion.contactId) return { ...base, unattributedReason: "no-contact" };
  const t = Date.parse(conversion.occurredAt);
  const touches = events
    .filter((e) => e.kind === "clicked" && e.contactId === conversion.contactId && e.campaignId && Date.parse(e.occurredAt) <= t && t - Date.parse(e.occurredAt) <= windowMs)
    .sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.id.localeCompare(b.id));
  const touch = model === "last-touch" ? touches[touches.length - 1] : touches[0];
  if (!touch) return { ...base, unattributedReason: "no-touch-in-window" };
  return { ...base, campaignId: touch.campaignId, variantId: touch.variantId, touchEventId: touch.id };
}

export function attributeAll(events: MarketingEvent[], options: AttributionOptions = {}): Attribution[] {
  return events.filter((e) => e.kind === "checkout_completed").map((c) => attributeConversion(c, events, options));
}

import type { Jurisdiction } from "@stackalign/audience-manager/types";
import type { PageDocument } from "@stackalign/page-editor/schema";

export const FUNNEL_SCHEMA_VERSION = 1 as const;
export const STEP_KINDS = ["landing", "opt-in", "sales", "upsell", "downsell", "thank-you", "checkout"] as const;
export type StepKind = (typeof STEP_KINDS)[number];
export type EdgeCondition = "default" | "submitted" | "accepted" | "declined" | "completed";

export interface StepVariant { id: string; weight: number; page: PageDocument }

export interface FunnelStep {
  id: string;
  kind: StepKind;
  title: string;
  /** URL path segment, unique within the funnel. */
  slug: string;
  page: PageDocument;
  variants?: StepVariant[];
  /** Required for opt-in steps. The server uses THIS text as consent evidence, never client-supplied copy. */
  consentText?: string;
  consentTags?: string[];
}

export interface FunnelEdge { id: string; from: string; to: string; condition: EdgeCondition }

export interface Funnel {
  schemaVersion: typeof FUNNEL_SCHEMA_VERSION;
  id: string;
  name: string;
  slug: string;
  status: "draft" | "published";
  entryStepId: string;
  steps: FunnelStep[];
  edges: FunnelEdge[];
  updatedAt: string;
}

export interface TrustedRequestContext { ip: string; userAgent: string; jurisdiction: Jurisdiction }

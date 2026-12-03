import { captureConsent } from "@stackalign/audience-manager/consent";
import type { MarketingEventSink } from "@stackalign/analytics";
import type { PageDocument } from "@stackalign/page-editor/schema";
import { assertValidFunnel } from "./graph";
import type { EdgeCondition, Funnel, FunnelStep, TrustedRequestContext } from "./types";

export class FunnelError extends Error {
  constructor(readonly code: "NOT_FOUND" | "NOT_PUBLISHED" | "INVALID_STEP" | "RATE_LIMITED", message: string) { super(message); this.name = "FunnelError"; }
}

export interface ResolvedStep { funnel: Funnel; step: FunnelStep; page: PageDocument; variantId?: string }
export interface OptInForm { email: string; firstName?: string; /** Must be an explicit, unticked-by-default affirmative action. */ consentChecked: boolean; /** Honeypot: real users never see or fill this field. */ website?: string }
export type OptInResult =
  | { status: "ok"; contactId: string; consentId: string; next: ResolvedStep | undefined }
  | { status: "rejected"; reason: "consent-not-given" | "honeypot" | "invalid-email" };

export interface FunnelRuntimeOptions {
  events: MarketingEventSink;
  now?: () => number;
  /** Max opt-in submissions per IP per window. */
  optInLimit?: { max: number; windowMs: number };
}

/** FNV-1a 32-bit. Stable across runtimes; used for deterministic variant assignment. */
export function hash32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) { h ^= input.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

export function pickVariant(step: FunnelStep, visitorKey: string): { page: PageDocument; variantId?: string } {
  if (!step.variants?.length) return { page: step.page };
  const total = step.variants.reduce((n, v) => n + v.weight, 0);
  let point = (hash32(`${step.id}\u0000${visitorKey}`) / 0x1_0000_0000) * total;
  for (const v of step.variants) { if (point < v.weight) return { page: v.page, variantId: v.id }; point -= v.weight; }
  const last = step.variants[step.variants.length - 1]!;
  return { page: last.page, variantId: last.id };
}

export class FunnelRuntime {
  private readonly funnels = new Map<string, Funnel>();
  private readonly attempts = new Map<string, number[]>();
  private readonly now: () => number;
  private readonly limit: { max: number; windowMs: number };

  constructor(private readonly options: FunnelRuntimeOptions) {
    this.now = options.now ?? Date.now;
    this.limit = options.optInLimit ?? { max: 5, windowMs: 60_000 };
  }

  /** Registers a published funnel; invalid graphs are refused. */
  publish(funnel: Funnel): void {
    if (funnel.status !== "published") throw new FunnelError("NOT_PUBLISHED", "Only published funnels can be served");
    assertValidFunnel(funnel);
    this.funnels.set(funnel.slug, structuredClone(funnel));
  }

  entryUrl(funnelSlug: string): string { return `/f/${funnelSlug}`; }

  /** Resolves `/f/{funnel}` (entry) or `/f/{funnel}/{step}` and records a funnel_viewed event. */
  async resolve(funnelSlug: string, stepSlug: string | undefined, visitor: { sessionId: string; contactId?: string }): Promise<ResolvedStep> {
    const funnel = this.funnels.get(funnelSlug);
    if (!funnel) throw new FunnelError("NOT_FOUND", `No published funnel "${funnelSlug}"`);
    const step = stepSlug ? funnel.steps.find((s) => s.slug === stepSlug) : funnel.steps.find((s) => s.id === funnel.entryStepId);
    if (!step) throw new FunnelError("NOT_FOUND", `No step "${stepSlug}" in funnel "${funnelSlug}"`);
    const { page, variantId } = pickVariant(step, visitor.contactId ?? visitor.sessionId);
    await this.emit("funnel_viewed", funnel, step, visitor, variantId);
    return { funnel, step, page, variantId };
  }

  nextStep(funnel: Funnel, stepId: string, condition: EdgeCondition): FunnelStep | undefined {
    const edge = funnel.edges.find((e) => e.from === stepId && e.condition === condition) ?? funnel.edges.find((e) => e.from === stepId && e.condition === "default");
    return edge ? funnel.steps.find((s) => s.id === edge.to) : undefined;
  }

  /**
   * Opt-in submission. Consent evidence text comes from the step definition, the contact + ConsentRecord are written
   * atomically by audience-manager, and the visitor then advances along the `submitted` edge.
   */
  async submitOptIn(funnelSlug: string, stepSlug: string, form: OptInForm, context: TrustedRequestContext, visitor: { sessionId: string }): Promise<OptInResult> {
    const funnel = this.funnels.get(funnelSlug);
    const step = funnel?.steps.find((s) => s.slug === stepSlug);
    if (!funnel || !step) throw new FunnelError("NOT_FOUND", "Unknown funnel step");
    if (step.kind !== "opt-in" || !step.consentText) throw new FunnelError("INVALID_STEP", "Step is not an opt-in step");
    this.enforceRateLimit(context.ip);
    if (form.website?.trim()) return { status: "rejected", reason: "honeypot" };
    if (form.consentChecked !== true) return { status: "rejected", reason: "consent-not-given" };
    let captured;
    try {
      captured = await captureConsent({ email: form.email, firstName: form.firstName, consentText: step.consentText, tags: step.consentTags }, { ip: context.ip, userAgent: context.userAgent, jurisdiction: context.jurisdiction, source: `funnel:${funnel.slug}/${step.slug}` }, this.now());
    } catch (error) {
      if (error instanceof TypeError && /email/i.test(error.message)) return { status: "rejected", reason: "invalid-email" };
      throw error;
    }
    await this.emit("form_submitted", funnel, step, { sessionId: visitor.sessionId, contactId: captured.contact.id });
    const next = this.nextStep(funnel, step.id, "submitted");
    const resolved = next ? await this.resolve(funnel.slug, next.slug, { sessionId: visitor.sessionId, contactId: captured.contact.id }) : undefined;
    return { status: "ok", contactId: captured.contact.id, consentId: captured.consent.id, next: resolved };
  }

  async checkoutStarted(funnelSlug: string, stepSlug: string, visitor: { sessionId: string; contactId?: string }): Promise<void> {
    const { funnel, step } = this.lookup(funnelSlug, stepSlug, "checkout");
    await this.emit("checkout_started", funnel, step, visitor);
  }

  async checkoutCompleted(funnelSlug: string, stepSlug: string, visitor: { sessionId: string; contactId?: string }, value?: { valueMinor: number; currency: string }): Promise<FunnelStep | undefined> {
    const { funnel, step } = this.lookup(funnelSlug, stepSlug, "checkout");
    await this.emit("checkout_completed", funnel, step, visitor, undefined, value);
    return this.nextStep(funnel, step.id, "completed");
  }

  private lookup(funnelSlug: string, stepSlug: string, kind: FunnelStep["kind"]) {
    const funnel = this.funnels.get(funnelSlug);
    const step = funnel?.steps.find((s) => s.slug === stepSlug);
    if (!funnel || !step) throw new FunnelError("NOT_FOUND", "Unknown funnel step");
    if (step.kind !== kind) throw new FunnelError("INVALID_STEP", `Step is not a ${kind} step`);
    return { funnel, step };
  }

  private enforceRateLimit(ip: string): void {
    const t = this.now();
    const recent = (this.attempts.get(ip) ?? []).filter((x) => t - x < this.limit.windowMs);
    if (recent.length >= this.limit.max) throw new FunnelError("RATE_LIMITED", "Too many submissions; try again later");
    recent.push(t); this.attempts.set(ip, recent);
  }

  private async emit(kind: "funnel_viewed" | "form_submitted" | "checkout_started" | "checkout_completed", funnel: Funnel, step: FunnelStep, who: { sessionId?: string; contactId?: string }, variantId?: string, value?: { valueMinor: number; currency: string }): Promise<void> {
    const occurredAt = new Date(this.now()).toISOString();
    const id = `funnel:${funnel.id}:${step.id}:${kind}:${who.contactId ?? who.sessionId}:${occurredAt}:${Math.random().toString(36).slice(2, 8)}`;
    const base = { id, occurredAt, source: "stackalign" as const, funnelId: funnel.id, stepId: step.id, sessionId: who.sessionId, contactId: who.contactId, variantId };
    await this.options.events.record(kind === "checkout_completed" ? { ...base, kind, valueMinor: value?.valueMinor, currency: value?.currency } : { ...base, kind });
  }
}

import { createBlock, createPageDocument, type BlockType } from "@stackalign/page-editor";
import type { Funnel, FunnelEdge, FunnelStep, StepKind } from "./types";

const DEFAULT_CONSENT = "I agree to receive marketing email about this offer. I can unsubscribe at any time.";
const T = "2026-01-01T00:00:00.000Z";

function page(funnelId: string, stepId: string, headline: string, body: string, cta?: string) {
  const doc = createPageDocument(headline, "web");
  doc.id = `${funnelId}:${stepId}`; doc.updatedAt = T;
  const heading = createBlock("heading" as BlockType, `${stepId}-h`); heading.props.text = headline;
  const para = createBlock("paragraph" as BlockType, `${stepId}-p`); para.props.text = body;
  doc.blocks = [heading, para];
  if (cta) { const b = createBlock("button" as BlockType, `${stepId}-b`); b.props.text = cta; b.props.href = "#next"; doc.blocks.push(b); }
  return doc;
}

type StepSpec = [id: string, kind: StepKind, headline: string, body: string, cta?: string];
type EdgeSpec = [from: string, to: string, condition: FunnelEdge["condition"]];

function build(id: string, name: string, steps: StepSpec[], edges: EdgeSpec[]): Funnel {
  const built: FunnelStep[] = steps.map(([sid, kind, headline, body, cta]) => ({
    id: sid, kind, title: headline, slug: sid, page: page(id, sid, headline, body, cta),
    ...(kind === "opt-in" ? { consentText: DEFAULT_CONSENT } : {}),
  }));
  return {
    schemaVersion: 1, id, name, slug: id, status: "draft", entryStepId: steps[0]![0], steps: built, updatedAt: T,
    edges: edges.map(([from, to, condition], i) => ({ id: `${id}-e${i + 1}`, from, to, condition })),
  };
}

/** Eight starter funnels. Consent text is a neutral default: replace it with wording that names your business before publishing. */
export const STARTER_FUNNELS: Funnel[] = [
  build("lead-magnet", "Lead magnet", [["landing", "landing", "Get the free guide", "A short guide delivered to your inbox.", "Send it to me"], ["optin", "opt-in", "Where should we send it?", "Enter your email to receive the guide."], ["thanks", "thank-you", "Check your inbox", "The guide is on its way."]],
    [["landing", "optin", "default"], ["optin", "thanks", "submitted"]]),
  build("product-launch", "Product launch", [["teaser", "landing", "Something new is coming", "Be first to hear when it launches.", "Notify me"], ["optin", "opt-in", "Join the launch list", "We will email you on launch day."], ["offer", "sales", "Launch offer", "Founding-customer pricing for a limited time.", "Buy now"], ["checkout", "checkout", "Checkout", "Complete your purchase."], ["thanks", "thank-you", "You're in", "Thanks for your order."]],
    [["teaser", "optin", "default"], ["optin", "offer", "submitted"], ["offer", "checkout", "accepted"], ["offer", "thanks", "declined"], ["checkout", "thanks", "completed"]]),
  build("webinar", "Webinar registration", [["landing", "landing", "Live webinar", "Learn the method in 45 minutes.", "Reserve my seat"], ["optin", "opt-in", "Save your seat", "We will send the joining link."], ["thanks", "thank-you", "You're registered", "Look out for the confirmation email."]],
    [["landing", "optin", "default"], ["optin", "thanks", "submitted"]]),
  build("waitlist", "Waitlist", [["landing", "landing", "Join the waitlist", "Early access opens soon.", "Join"], ["optin", "opt-in", "Reserve your place", "Tell us where to send your invitation."], ["thanks", "thank-you", "You're on the list", "We'll be in touch."]],
    [["landing", "optin", "default"], ["optin", "thanks", "submitted"]]),
  build("tripwire", "Tripwire with upsell", [["landing", "landing", "A small first step", "Low-cost starter offer.", "See the offer"], ["offer", "sales", "Starter bundle", "Everything you need to begin.", "Add to cart"], ["checkout", "checkout", "Checkout", "Complete your purchase."], ["upsell", "upsell", "Upgrade your order", "Add the full course at a discount.", "Yes, upgrade"], ["downsell", "downsell", "How about the lite version?", "A smaller add-on for less.", "Add lite"], ["thanks", "thank-you", "Thank you", "Your order is confirmed."]],
    [["landing", "offer", "default"], ["offer", "checkout", "accepted"], ["offer", "thanks", "declined"], ["checkout", "upsell", "completed"], ["upsell", "thanks", "accepted"], ["upsell", "downsell", "declined"], ["downsell", "thanks", "accepted"], ["downsell", "thanks", "declined"]]),
  build("newsletter", "Newsletter signup", [["optin", "opt-in", "Subscribe to the newsletter", "One useful email a week."], ["thanks", "thank-you", "Welcome aboard", "Your first issue is coming."]],
    [["optin", "thanks", "submitted"]]),
  build("free-trial", "Free trial", [["landing", "landing", "Try it free", "No card needed for 14 days.", "Start trial"], ["optin", "opt-in", "Create your trial", "We'll email your access details."], ["plans", "sales", "Pick a plan when you're ready", "Plans start small and scale.", "View plans"], ["thanks", "thank-you", "Trial started", "Check your email to get going."]],
    [["landing", "optin", "default"], ["optin", "plans", "submitted"], ["plans", "thanks", "default"]]),
  build("consultation", "Consultation booking", [["landing", "landing", "Book a free consultation", "Thirty minutes, no obligation.", "Book now"], ["optin", "opt-in", "Your details", "We'll confirm your slot by email."], ["thanks", "thank-you", "Request received", "We will confirm shortly."]],
    [["landing", "optin", "default"], ["optin", "thanks", "submitted"]]),
];

export function getStarterFunnel(slug: string): Funnel {
  const f = STARTER_FUNNELS.find((x) => x.slug === slug);
  if (!f) throw new Error(`Unknown starter funnel: ${slug}`);
  return structuredClone(f);
}

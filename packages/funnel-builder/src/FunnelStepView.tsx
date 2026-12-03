import { useState, type FormEvent } from "react";
import { renderWeb } from "@stackalign/page-editor";
import type { OptInForm, ResolvedStep } from "./runtime";
import type { EdgeCondition } from "./types";

export interface FunnelStepViewProps {
  resolved: ResolvedStep;
  onSubmitOptIn?: (form: OptInForm) => Promise<string | void>;
  /** Move along the edge for `condition`. Offer steps accept/decline; landing steps continue; checkout is a preview skip (no payment provider is connected). */
  onAdvance?: (condition: EdgeCondition) => void;
}

/** Renders a funnel step with the shared web renderer. Opt-in steps show their exact consent text next to an UNCHECKED checkbox. */
export function FunnelStepView({ resolved, onSubmitOptIn, onAdvance }: FunnelStepViewProps) {
  const { step, page } = resolved;
  const [email, setEmail] = useState("");
  const [checked, setChecked] = useState(false);
  const [website, setWebsite] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!checked) { setStatus("Please tick the box to agree before continuing."); return; }
    setBusy(true);
    try { const message = await onSubmitOptIn?.({ email, consentChecked: checked, website }); if (message) setStatus(message); }
    catch (error) { setStatus(error instanceof Error ? error.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  return (
    <div data-funnel-step={step.id} data-step-kind={step.kind}>
      {renderWeb(page)}
      {step.kind === "opt-in" && (
        <form onSubmit={submit} aria-label="Sign-up form">
          <label>Email address<input type="email" name="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <div aria-hidden="true" style={{ position: "absolute", left: "-10000px" }}>
            <label>Leave this field empty<input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
          </div>
          <label><input type="checkbox" name="consent" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> <span data-consent-text>{step.consentText}</span></label>
          <button type="submit" disabled={busy}>{busy ? "Saving…" : "Continue"}</button>
          <output role="status">{status}</output>
        </form>
      )}
      {onAdvance && step.kind === "landing" && <button type="button" onClick={() => onAdvance("default")}>Continue</button>}
      {onAdvance && (step.kind === "sales" || step.kind === "upsell" || step.kind === "downsell") && (
        <div role="group" aria-label="Offer choices"><button type="button" onClick={() => onAdvance("accepted")}>Accept offer</button> <button type="button" onClick={() => onAdvance("declined")}>No thanks</button></div>
      )}
      {step.kind === "checkout" && <p role="note">Payments are not connected in this build.</p>}
      {onAdvance && step.kind === "checkout" && <button type="button" onClick={() => onAdvance("completed")}>Skip checkout (preview only)</button>}
    </div>
  );
}

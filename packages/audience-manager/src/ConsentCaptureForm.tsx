import { useState, type FormEvent } from "react";
import { captureConsent } from "./consent";
import type { ConsentCaptureContext } from "./types";

export interface ConsentCaptureFormProps {
  consentText: string;
  context: ConsentCaptureContext;
  onCaptured?: (contactId: string) => void;
}

/** The displayed copy is passed unchanged to captureConsent as the evidence text. */
export function ConsentCaptureForm({ consentText, context, onCaptured }: ConsentCaptureFormProps) {
  const [email, setEmail] = useState("");
  const [postalAddress, setPostalAddress] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accepted) { setStatus("Please provide consent before continuing."); return; }
    setBusy(true);
    try {
      const result = await captureConsent({ email, postalAddress, consentText }, context);
      onCaptured?.(result.contact.id);
      setStatus("Subscription recorded.");
      setEmail("");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to record consent.");
    } finally { setBusy(false); }
  }

  return <form onSubmit={submit} aria-label="Marketing opt-in form">
    <label>Email address<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
    <label>Postal address<input value={postalAddress} onChange={(event) => setPostalAddress(event.target.value)} /></label>
    <p>{consentText}</p>
    <label><input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} /> I agree to receive marketing email.</label>
    <button type="submit" disabled={busy || !accepted}>{busy ? "Saving…" : "Subscribe"}</button>
    <output role="status">{status}</output>
  </form>;
}

import { useSyncExternalStore } from "react";
import { getAttestations, setAttestations, subscribeAttestations } from "../services";

/** Operator attestations and sender profile that the AudienceManager.canSend() gate reads. Anything missing = sending stays blocked. */
export function AttestationPanel() {
  const a = useSyncExternalStore(subscribeAttestations, getAttestations);
  return (
    <fieldset className="studio-attest">
      <legend>Sending prerequisites (set by your mail server configuration)</legend>
      <label><span><input type="checkbox" checked={a.senderAuthenticated} onChange={(e) => setAttestations({ ...a, senderAuthenticated: e.target.checked })} /> Sender domain is authenticated (SPF, DKIM, DMARC)</span></label>
      <label><span><input type="checkbox" checked={a.listUnsubscribeHeader} onChange={(e) => setAttestations({ ...a, listUnsubscribeHeader: e.target.checked })} /> The mail server adds a List-Unsubscribe header</span></label>
      <label>From name<input type="text" value={a.fromName} onChange={(e) => setAttestations({ ...a, fromName: e.target.value })} /></label>
      <label>Sender physical postal address<input type="text" value={a.physicalAddress} onChange={(e) => setAttestations({ ...a, physicalAddress: e.target.value })} /></label>
    </fieldset>
  );
}

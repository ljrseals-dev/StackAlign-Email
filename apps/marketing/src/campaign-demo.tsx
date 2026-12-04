import { useMemo, useState } from "react";
import { captureConsent } from "../../../packages/audience-manager/src/consent";
import { CampaignEngine } from "../../../packages/campaign-engine/src/engine";
import type { CampaignSend } from "../../../packages/campaign-engine/src/types";
import "./campaign-demo.css";

export function CampaignDemo() {
  const [status, setStatus] = useState("Create a compliant test contact, then schedule a campaign 60 seconds ahead.");
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [sendCount, setSendCount] = useState(0);
  const [error, setError] = useState("");
  const sent: CampaignSend[] = useMemo(() => [], []);
  const engine = useMemo(() => new CampaignEngine({ enqueue: async (send) => {
    if (!sent.some((item) => item.idempotencyKey === send.idempotencyKey)) sent.push(send);
    setSendCount(sent.length);
    return { accepted: true, externalJobId: send.id };
  } }), [sent]);

  async function createAndSchedule() {
    setError("");
    try {
      const { contact } = await captureConsent({
        email: "m3-campaign-acceptance@stackalign.example",
        postalAddress: "1 StackAlign Test Way, Boston, MA 02110",
        consentText: "I agree to receive the StackAlign campaign acceptance-test email."
      }, { ip: "192.0.2.10", userAgent: navigator.userAgent, source: "m3-playwright-acceptance", jurisdiction: "GDPR" });
      const id = "m3-campaign-acceptance";
      await engine.create({ id, name: "M3 exactly-once acceptance", recipientContactIds: [contact.id], listUnsubscribeHeaderPresent: true, senderAuthenticated: true, sender: { fromName: "StackAlign Test", physicalAddress: "1 Sender Way, Boston, MA 02110" }, timezone: "UTC", rateLimitPerHour: 10 });
      await engine.schedule(id, Date.now() + 60_000);
      setCampaignId(id);
      setStatus("Scheduled for 60 seconds from creation. Advance the browser clock, then dispatch.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to schedule campaign.");
    }
  }

  async function dispatch() {
    if (!campaignId) return;
    setError("");
    try {
      const result = await engine.dispatchDue(campaignId);
      setStatus(`Dispatch complete: ${result.accepted} accepted, ${result.queued} queued. State: ${result.campaign.status}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Dispatch failed.");
    }
  }

  return <main className="campaign-demo">
    <p className="eyebrow">STACKALIGN MARKETING STUDIO · M3 ACCEPTANCE HARNESS</p>
    <h1>Campaign scheduling</h1>
    <p>Exercises the real campaign engine and audience compliance gate with a deterministic local submission backend.</p>
    <div className="campaign-actions">
      <button onClick={createAndSchedule}>Create campaign · schedule +60s</button>
      <button onClick={dispatch} disabled={!campaignId}>Dispatch due campaign</button>
    </div>
    <section aria-live="polite" className="campaign-status">
      <strong>Campaign status</strong>
      <p data-testid="campaign-status">{status}</p>
      <p>Accepted sends: <strong data-testid="send-count">{sendCount}</strong></p>
      {campaignId && <p>Campaign ID: <code>{campaignId}</code></p>}
      {error && <p role="alert">{error}</p>}
    </section>
  </main>;
}

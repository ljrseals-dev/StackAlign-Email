import { useCallback, useEffect, useState } from "react";
import { PageEditor } from "@stackalign/page-editor";
import { getAudienceDatabase } from "@stackalign/audience-manager/database";
import { getCampaignDatabase } from "@stackalign/campaign-engine/database";
import type { Campaign } from "@stackalign/campaign-engine/types";
import { getMarketingOutboxDatabase } from "@stackalign/marketing-send-bridge";
import { listPageDocuments, type PageDocument } from "@stackalign/page-editor";
import { campaignEngine, deliverQueued, getAttestations, getSender } from "../services";
import { DeliveryPanel } from "./DeliveryPanel";
import { AttestationPanel } from "./AttestationPanel";

type Tab = "campaigns" | "editor";
const localInput = (ms: number) => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000); return d.toISOString().slice(0, 16); };

export default function CampaignsView() {
  const [tab, setTab] = useState<Tab>("campaigns");
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [outbox, setOutbox] = useState({ pending: 0, submitted: 0 });
  const [documents, setDocuments] = useState<PageDocument[]>([]); const [documentId, setDocumentId] = useState(""); const [subject, setSubject] = useState("");
  const [name, setName] = useState(""); const [when, setWhen] = useState(localInput(Date.now() + 10 * 60_000));
  const [message, setMessage] = useState(""); const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setCampaigns((await getCampaignDatabase().campaigns.toArray()).sort((a, b) => b.createdAt - a.createdAt));
    const jobs = await getMarketingOutboxDatabase().marketingOutbox.toArray();
    setOutbox({ pending: jobs.filter((j) => j.status !== "submitted").length, submitted: jobs.filter((j) => j.status === "submitted").length });
  }, []);
  useEffect(() => { void refresh(); void listPageDocuments().then(setDocuments).catch(() => setDocuments([])); }, [refresh, tab]);

  async function run(action: () => Promise<unknown>, ok: string) {
    setError(""); setMessage("");
    try { const r = await action(); setMessage(typeof r === "string" ? r : ok); }
    catch (e) {
      const blockers = (e as { blockers?: Array<{ message: string }> }).blockers;
      setError(blockers ? `${(e as Error).message} ${[...new Set(blockers.map((b) => b.message))].join(" ")}` : e instanceof Error ? e.message : "Failed");
    }
    await refresh();
  }

  async function create() {
    await run(async () => {
      const recipients = (await getAudienceDatabase().contacts.where("status").equals("active").toArray()).map((c) => c.id);
      const attest = getAttestations();
      const id = `cmp-${Date.now().toString(36)}`;
      await campaignEngine.create({ id, name: name.trim(), subject: subject.trim() || undefined, variants: documentId ? [{ id: "default", name: "Default", contentDocumentId: documentId, weight: 1 }] : undefined, recipientContactIds: recipients, listUnsubscribeHeaderPresent: attest.listUnsubscribeHeader, senderAuthenticated: attest.senderAuthenticated, sender: getSender(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, rateLimitPerHour: 500 });
      await campaignEngine.schedule(id, new Date(when).getTime());
      setName("");
    }, "Campaign scheduled.");
  }

  return (
    <section className="studio" aria-labelledby="campaigns-h">
      <div className="eyebrow">MARKETING STUDIO</div>
      <h1 id="campaigns-h">Campaigns</h1>
      <p className="lede">Schedule email campaigns to active, consented contacts. Every campaign passes the compliance gate again immediately before it starts sending.</p>
      <div className="tabs" role="tablist" aria-label="Campaign tools">
        <button type="button" role="tab" aria-selected={tab === "campaigns"} onClick={() => setTab("campaigns")}>Campaigns</button>
        <button type="button" role="tab" aria-selected={tab === "editor"} onClick={() => setTab("editor")}>Email editor</button>
      </div>
      {tab === "editor" ? <PageEditor /> : (
        <>
          <div className="studio-banner" role="note">No mail-server submission service is connected to this workspace. Dispatched sends are stored durably in the marketing outbox ({outbox.pending} waiting, {outbox.submitted} submitted) and are delivered only when a server-side submission service drains it.</div>
          <DeliveryPanel /><AttestationPanel />
          <div className="row">
            <label>Name<input type="text" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label>Subject<input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
            <label>Email content<select value={documentId} onChange={(e) => setDocumentId(e.target.value)}><option value="">(none — cannot be delivered)</option>{documents.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</select></label>
            <label>Send at<input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
            <button type="button" className="primary" disabled={!name.trim()} onClick={() => void create()}>Schedule to all active contacts</button>
            <button type="button" onClick={() => void run(async () => { const r = await deliverQueued(); return `Delivered ${r.submitted}, failed ${r.failed}, waiting ${r.pending}; ${r.unsubscribed} unsubscribe(s) applied.`; }, "Delivery run finished.")}>Send queued now</button>
            <button type="button" onClick={() => void run(async () => { const r = await campaignEngine.dispatchScheduledDue(); if (!r.length) throw new Error("Nothing is due yet."); }, "Dispatched due campaigns.")}>Run scheduler now</button>
          </div>
          <div role="status" aria-live="polite">{message}</div>{error && <div className="error" role="alert">{error}</div>}
          <table>
            <thead><tr><th scope="col">Campaign</th><th scope="col">Status</th><th scope="col">Send at</th><th scope="col">Recipients</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {campaigns.length === 0 ? <tr><td colSpan={5}>No campaigns yet.</td></tr> : campaigns.map((c) => (
                <tr key={c.id}>
                  <th scope="row">{c.name}</th><td><span className="pill">{c.status}</span>{c.pauseReason ? ` — ${c.pauseReason}` : ""}</td>
                  <td>{c.sendAt ? new Date(c.sendAt).toLocaleString() : "—"}</td><td>{c.recipientContactIds.length}</td>
                  <td>
                    {c.status === "sending" && <button type="button" onClick={() => void run(() => campaignEngine.pause(c.id), "Paused.")}>Pause</button>}
                    {c.status === "paused" && <button type="button" onClick={() => void run(() => campaignEngine.resume(c.id), "Resumed.")}>Resume</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

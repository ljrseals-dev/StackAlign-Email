import { useCallback, useEffect, useState } from "react";
import { ConsentCaptureForm, withdrawConsent, type Contact } from "@stackalign/audience-manager";
import { getAudienceDatabase } from "@stackalign/audience-manager/database";
import { importPublicOptIns } from "../services";

interface Row { contact: Contact; consent: "granted" | "withdrawn" | "none" }

export default function AudienceView() {
  const [rows, setRows] = useState<Row[]>([]);
  const [importMsg, setImportMsg] = useState("");
  const refresh = useCallback(async () => {
    const db = getAudienceDatabase();
    const contacts = await db.contacts.orderBy("createdAt").reverse().toArray();
    setRows(await Promise.all(contacts.map(async (contact) => {
      const latest = (await db.consentRecords.where("contactId").equals(contact.id).toArray()).sort((a, b) => b.timestamp - a.timestamp)[0];
      return { contact, consent: latest?.status ?? "none" } as Row;
    })));
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  return (
    <section className="studio" aria-labelledby="audience-h">
      <div className="eyebrow">MARKETING STUDIO</div>
      <h1 id="audience-h">Audience</h1>
      <div className="row">
        <button type="button" onClick={() => void importPublicOptIns().then((n) => { setImportMsg(`Imported ${n} public sign-up(s).`); return refresh(); }).catch((e: unknown) => setImportMsg(e instanceof Error && e.name === "SubmissionNotConnectedError" ? "Sign in or connect the server on the Campaigns tab first." : e instanceof Error ? e.message : "Import failed"))}>Import public sign-ups</button>
        <span role="status" aria-live="polite">{importMsg}</span>
      </div>
      <p className="lede">Contacts exist here with auditable consent. A contact imported from another system is never treated as consented until a consent record is captured.</p>
      <h2>Add a contact with consent</h2>
      <div className="studio-banner" role="note">This form records consent from this device for testing and in-person sign-ups. Public sign-ups should capture consent through a funnel opt-in step on a server that supplies the visitor's real IP address and user agent.</div>
      <ConsentCaptureForm consentText="I agree to receive marketing email. I can unsubscribe at any time." context={{ ip: "127.0.0.1", userAgent: navigator.userAgent, source: "workspace:audience", jurisdiction: "CAN_SPAM" }} onCaptured={() => void refresh()} />
      <h2>Contacts</h2>
      <table>
        <thead><tr><th scope="col">Email</th><th scope="col">Status</th><th scope="col">Consent</th><th scope="col">Jurisdiction</th><th scope="col">Actions</th></tr></thead>
        <tbody>
          {rows.length === 0 ? <tr><td colSpan={5}>No contacts yet.</td></tr> : rows.map(({ contact, consent }) => (
            <tr key={contact.id}>
              <th scope="row">{contact.email}</th><td><span className="pill">{contact.status}</span></td><td>{consent}</td><td>{contact.jurisdiction}</td>
              <td>{contact.status === "active" && <button type="button" onClick={() => void withdrawConsent(contact.id, { ip: "127.0.0.1", userAgent: navigator.userAgent, source: "workspace:audience", jurisdiction: contact.jurisdiction }).then(refresh)}>Withdraw consent</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

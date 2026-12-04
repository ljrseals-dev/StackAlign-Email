import { expect, test } from "@playwright/test";
import { SMTPServer } from "smtp-server";
import { simpleParser, type ParsedMail } from "mailparser";
import { resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { SubmissionService } from "../../packages/mail-submission/src/service";
import { hashPassword } from "../../packages/mail-submission/src/auth";

test("browser → server → SMTP: sign in, deliver a consented campaign, then honour one-click unsubscribe", async ({ page }) => {
  const received: ParsedMail[] = [];
  const smtp = new SMTPServer({ authOptional: true, disabledCommands: ["STARTTLS"], onData(stream, _s, cb) { simpleParser(stream).then((m) => { received.push(m); cb(); }, cb); } });
  await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", r));
  const service = new SubmissionService({ smtp: { host: "127.0.0.1", port: (smtp.server.address() as AddressInfo).port, ignoreTLS: true }, fromAddress: "news@example.test", apiToken: "a".repeat(24), unsubscribeSecret: "b".repeat(24), publicBaseUrl: "https://mail.example.test",
    users: [{ username: "admin", passwordHash: await hashPassword("correct horse battery") }], staticDir: resolve("dist") });
  const http = service.createServer(); await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  try {
    await page.clock.install({ time: new Date("2026-12-02T12:00:00.000Z") });
    await page.goto(`${base}/#/campaigns`);
    // Seed an email document the way the editor stores it.
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open("stackalign-marketing-editor", 1); r.onupgradeneeded = () => { const s = r.result.createObjectStore("documents", { keyPath: "id" }); s.createIndex("by-updated", "updatedAt"); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const doc = { schemaVersion: 1, id: "doc-1", title: "December news", mode: "email", updatedAt: new Date().toISOString(), blocks: [{ id: "b1", type: "paragraph", props: { text: "Hello from StackAlign" } }] };
      await new Promise<void>((res, rej) => { const t = db.transaction("documents", "readwrite"); t.objectStore("documents").put(doc); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
      db.close();
    });

    await page.getByRole("button", { name: "Audience" }).click();
    await page.getByLabel("Email address").fill("reader@example.test");
    await page.getByRole("checkbox", { name: "I agree to receive marketing email." }).check();
    await page.getByRole("button", { name: "Subscribe" }).click();
    await expect(page.getByRole("row").filter({ hasText: "reader@example.test" })).toContainText("granted");

    await page.getByRole("button", { name: "Campaigns" }).click();
    await page.getByLabel("Username").fill("admin");
    await page.getByLabel("Password").fill("wrong password!!");
    await page.getByRole("button", { name: "Sign in (this server)" }).click();
    await expect(page.getByRole("alert")).toContainText("Invalid username or password");
    await page.getByLabel("Password").fill("correct horse battery");
    await page.getByRole("button", { name: "Sign in (this server)" }).click();
    await expect(page.getByText("Delivery service (connected)")).toBeVisible();

    await page.getByLabel("From name").fill("Acme Co");
    await page.getByLabel("Sender physical postal address").fill("1 Sender Way, Boston, MA 02110");
    await page.getByLabel("Sender domain is authenticated").check();
    await page.getByLabel("The mail server adds a List-Unsubscribe header").check();
    await page.getByLabel("Name", { exact: true }).fill("December");
    await page.getByLabel("Subject").fill("Our December update");
    await page.getByLabel("Email content").selectOption("doc-1");
    await page.getByRole("button", { name: "Schedule to all active contacts" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Campaign scheduled." })).toBeVisible();
    await page.clock.fastForward(11 * 60_000);
    await page.getByRole("button", { name: "Run scheduler now" }).click();
    await expect(page.getByText(/1 waiting, 0 submitted/)).toBeVisible();
    await page.getByRole("button", { name: "Send queued now" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Delivered 1, failed 0, waiting 0" })).toBeVisible();
    await expect(page.getByText(/0 waiting, 1 submitted/)).toBeVisible();

    expect(received).toHaveLength(1);
    const mail = received[0]!;
    expect(mail.subject).toBe("Our December update");
    expect(mail.html).toContain("Hello from StackAlign");
    expect(mail.html).toContain("1 Sender Way, Boston, MA 02110");
    const link = /<(https:\/\/mail\.example\.test\/u\/([^>]+))>/.exec(mail.headerLines.find((h) => h.key === "list-unsubscribe")!.line)!;
    expect(mail.html).toContain(link[1]!); // body link equals header link
    expect(mail.headerLines.find((h) => h.key === "list-unsubscribe-post")).toBeTruthy();
    // The `sent` analytics event exists only because SMTP accepted the message.
    await page.getByRole("button", { name: "Analytics" }).click();
    const sent = await page.evaluate(async () => { const db = await new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open("stackalign-marketing-analytics"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); const rows = await new Promise<any[]>((res) => { const g = db.transaction("events").objectStore("events").getAll(); g.onsuccess = () => res(g.result); }); db.close(); return rows.filter((e) => e.kind === "sent").length; });
    expect(sent).toBe(1);

    // Recipient clicks one-click unsubscribe at the service; the workspace imports it and the contact is suppressed.
    expect((await fetch(`${base}/u/${link[2]}`, { method: "POST" })).status).toBe(200);
    await page.getByRole("button", { name: "Campaigns" }).click();
    await page.getByRole("button", { name: "Send queued now" }).click();
    await expect(page.getByRole("status").filter({ hasText: "1 unsubscribe(s) applied" })).toBeVisible();
    await page.getByRole("button", { name: "Audience" }).click();
    await expect(page.getByRole("row").filter({ hasText: "reader@example.test" })).not.toContainText("granted");
  } finally { http.close(); await new Promise((r) => smtp.close(() => r(null))); }
});

import { expect, test, type Page } from "@playwright/test";

const SIX = ["Mail", "Campaigns", "Funnels", "Audience", "Automation", "Analytics"];
const MARKETING_MODULES = /(views\/(Campaigns|Funnels|Audience|Automation|Analytics)View|packages\/(campaign-engine|funnel-builder|marketing-automation|analytics|marketing-send-bridge|page-editor|audience-manager))/;

async function idb(page: Page, dbName: string, store: string) {
  return page.evaluate(async ({ dbName, store }) => {
    // Never open a database that does not exist yet: that would create an empty one and distort the app's own first open.
    if (!(await indexedDB.databases()).some((d) => d.name === dbName)) return [] as any[];
    const db = await new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open(dbName); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const rows = await new Promise<any[]>((res, rej) => { const g = db.transaction(store).objectStore(store).getAll(); g.onsuccess = () => res(g.result); g.onerror = () => rej(g.error); });
    db.close(); return rows;
  }, { dbName, store });
}

test("one workspace: mail loads first, the six rail items exist, and no Marketing Studio code is fetched until it is opened", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (r) => requested.push(new URL(r.url()).pathname));
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  const rail = page.getByRole("navigation", { name: "Workspace" });
  await expect(rail.getByRole("button")).toHaveCount(6);
  for (const label of SIX) await expect(rail.getByRole("button", { name: label })).toBeVisible();
  await expect(rail.getByRole("button", { name: "Mail" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Mail", level: 1 })).toBeVisible();
  await expect(page.locator(".count")).toHaveText("0"); // baseline: empty inbox before any seed
  expect(requested.filter((p) => MARKETING_MODULES.test(p)), "Marketing Studio modules fetched on first load").toEqual([]);

  await rail.getByRole("button", { name: "Campaigns" }).click();
  await expect(page.getByRole("heading", { name: "Campaigns", level: 1 })).toBeVisible();
  expect(requested.some((p) => /CampaignsView/.test(p))).toBe(true);
  expect(errors).toEqual([]);
});

test("hash deep links open the right workspace and back/forward works", async ({ page }) => {
  await page.goto("/#/analytics");
  await expect(page.getByRole("heading", { name: "Analytics", level: 1 })).toBeVisible();
  await expect(page.getByText("Opens (unreliable — Apple MPP)").first()).toBeVisible();
  await page.getByRole("button", { name: "Mail" }).click();
  await expect(page.getByRole("heading", { name: "Mail", level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Analytics", level: 1 })).toBeVisible();
});

test("funnel opt-in writes a contact and ConsentRecord with the step's exact text, then shows thank-you; audience and analytics reflect it", async ({ page }) => {
  await page.goto("/#/funnels");
  await expect(page.getByRole("status").filter({ hasText: "Flow is valid." })).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Published preview — step “Get the free guide”/ })).toBeVisible();
  expect(await idb(page, "stackalign-marketing-audience", "contacts")).toHaveLength(0); // baseline

  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("[data-consent-text]")).toHaveText("I agree to receive marketing email about this offer. I can unsubscribe at any time.");
  await page.getByLabel("Email address").fill("flow@example.test");
  await page.getByRole("button", { name: "Continue" }).click(); // consent box still unticked
  await expect(page.getByRole("status").filter({ hasText: "tick the box" })).toBeVisible();
  expect(await idb(page, "stackalign-marketing-audience", "consentRecords")).toHaveLength(0);

  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("h1.stackalign-page-title", { hasText: "Check your inbox" })).toBeVisible();
  const contacts = await idb(page, "stackalign-marketing-audience", "contacts");
  const consents = await idb(page, "stackalign-marketing-audience", "consentRecords");
  expect(contacts).toHaveLength(1);
  expect(contacts[0]).toMatchObject({ email: "flow@example.test", status: "active" });
  expect(consents).toHaveLength(1);
  expect(consents[0]).toMatchObject({ contactId: contacts[0].id, status: "granted", source: "funnel:lead-magnet/optin", consentText: "I agree to receive marketing email about this offer. I can unsubscribe at any time." });

  await page.getByRole("button", { name: "Audience" }).click();
  const row = page.getByRole("row").filter({ hasText: "flow@example.test" });
  await expect(row).toContainText("granted");

  await page.getByRole("button", { name: "Analytics" }).click();
  await expect(page.getByRole("heading", { name: "Funnel: Lead magnet" })).toBeVisible();
  const events = await idb(page, "stackalign-marketing-analytics", "events");
  expect(events.filter((e) => e.kind === "form_submitted")).toHaveLength(1);
  expect(events.filter((e) => e.kind === "funnel_viewed").map((e) => e.stepId)).toEqual(["landing", "optin", "thanks"]);
});

test("a funnel with an inescapable loop cannot be published", async ({ page }) => {
  await page.goto("/#/funnels");
  await page.getByRole("toolbar", { name: "Funnel tools" }).getByLabel("From").selectOption("optin");
  await page.getByRole("toolbar", { name: "Funnel tools" }).getByLabel("To").selectOption("landing");
  await page.getByRole("toolbar", { name: "Funnel tools" }).getByLabel("When").selectOption("submitted");
  await page.getByRole("button", { name: "Connect" }).click();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /Invalid funnel/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Published preview/ })).toHaveCount(0);
});

test("campaigns stay blocked until sender prerequisites are attested, then dispatch into the durable outbox (never claiming delivery)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-02T12:00:00.000Z") });
  await page.goto("/#/audience");
  await page.getByLabel("Email address").fill("camp@example.test");
  await page.getByRole("checkbox", { name: "I agree to receive marketing email." }).check();
  await page.getByRole("button", { name: "Subscribe" }).click();
  await expect(page.getByRole("row").filter({ hasText: "camp@example.test" })).toContainText("granted");

  await page.getByRole("button", { name: "Campaigns" }).click();
  await expect(page.getByText("No campaigns yet.")).toBeVisible(); // baseline
  await page.getByLabel("Name", { exact: true }).fill("Winter news");
  await page.getByRole("button", { name: "Schedule to all active contacts" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Campaign scheduled." })).toBeVisible();
  await page.clock.fastForward(11 * 60_000);
  await page.getByRole("button", { name: "Run scheduler now" }).click();
  await expect(page.getByRole("alert")).toContainText(/blocked by \d+ compliance requirement/);
  await expect(page.getByRole("row").filter({ hasText: "Winter news" })).toContainText("scheduled");
  await expect(page.getByText("0 waiting, 0 submitted")).toBeVisible();

  // Attest, and the campaign created earlier was snapshotted with false flags: create a fresh one.
  await page.getByLabel("From name").fill("Test Sender");
  await page.getByLabel("Sender physical postal address").fill("1 Sender Way, Boston, MA 02110");
  await page.getByLabel("Sender domain is authenticated").check();
  await page.getByLabel("The mail server adds a List-Unsubscribe header").check();
  // The "Send at" field was prefilled before the clock moved; set it to ten minutes from the page's current time.
  await page.getByLabel("Send at").fill(await page.evaluate(() => { const ms = Date.now() + 10 * 60_000; return new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16); }));
  await page.getByLabel("Name", { exact: true }).fill("Winter news 2");
  await page.getByRole("button", { name: "Schedule to all active contacts" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Campaign scheduled." })).toBeVisible();
  await page.clock.fastForward(11 * 60_000);
  await page.getByRole("button", { name: "Run scheduler now" }).click();
  await expect(page.getByRole("alert")).toBeVisible(); // the first (un-attested) campaign is still blocked and reported
  const second = page.getByRole("row").filter({ hasText: "Winter news 2" });
  await expect(second).toContainText(/sent|sending/);
  await expect(page.getByText(/1 waiting, 0 submitted/)).toBeVisible();
  expect(await idb(page, "stackalign-marketing-outbox", "marketingOutbox")).toHaveLength(1);
  expect((await idb(page, "stackalign-marketing-analytics", "events")).filter((e) => e.kind === "sent")).toHaveLength(0);
});

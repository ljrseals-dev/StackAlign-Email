import { test, expect } from "@playwright/test";

test("marketing opt-in persists an auditable ConsentRecord in IndexedDB", async ({ page }) => {
  await page.goto("/marketing-consent.html");
  await expect(page.getByRole("heading", { name: "Join the StackAlign list" })).toBeVisible();
  await page.getByLabel("Email address").fill("auditable@example.test");
  await page.getByLabel("Postal address").fill("10 Consent Avenue, Portland, OR 97201");
  const exactConsentText = "I agree to receive StackAlign product news and educational email. I can unsubscribe at any time.";
  await expect(page.getByText(exactConsentText)).toBeVisible();
  await page.getByLabel("I agree to receive marketing email.").check();
  await page.getByRole("button", { name: "Subscribe" }).click();
  await expect(page.getByRole("status")).toHaveText("Subscription recorded.");

  const stored = await page.evaluate(async () => {
    const request = indexedDB.open("stackalign-marketing-audience") /* Dexie stores schema v1 as IndexedDB version 10 */;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(["contacts", "consentRecords"], "readonly");
    const contacts = await new Promise<any[]>((resolve, reject) => {
      const get = tx.objectStore("contacts").getAll();
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    const consents = await new Promise<any[]>((resolve, reject) => {
      const get = tx.objectStore("consentRecords").getAll();
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    db.close();
    return { contacts, consents };
  });
  expect(stored.contacts).toHaveLength(1);
  expect(stored.contacts[0]).toMatchObject({ email: "auditable@example.test", postalAddress: "10 Consent Avenue, Portland, OR 97201", jurisdiction: "GDPR", status: "active" });
  expect(stored.consents).toHaveLength(1);
  expect(stored.consents[0]).toMatchObject({
    contactId: stored.contacts[0].id,
    purpose: "email_marketing",
    status: "granted",
    source: "marketing-opt-in-demo",
    ip: "203.0.113.42",
    userAgent: expect.any(String),
    consentText: exactConsentText,
    jurisdiction: "GDPR"
  });
  expect(stored.consents[0].timestamp).toEqual(expect.any(Number));
});

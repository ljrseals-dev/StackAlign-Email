import "fake-indexeddb/auto";
import { test, expect } from "@playwright/test";
import type { Email } from "../../packages/domain/src/models";
import { MockJmapServer } from "../../apps/mock-jmap-server/src/server";
import { MailSyncEngine } from "../../packages/sync-engine/src/mail-sync";
import { getDatabase, resetDatabaseForTests } from "../../packages/storage/src/database";

function email(id: string): Email {
  return { id, threadId: `thread-${id}`, mailboxIds: { inbox: true }, keywords: {}, from: [{ email: "sender@example.test" }], to: [{ email: "reader@example.test" }], subject: `Message ${id}`, receivedAt: new Date(0).toISOString(), preview: "Pagination fixture" };
}

test("600 changes paginate into two pages and all 602 messages render", async ({ page }) => {
  await resetDatabaseForTests();
  const db = await getDatabase();
  await db.clear("emails");
  await db.clear("syncState");
  const server = new MockJmapServer(500);
  server.create(email("seed-1"));
  server.create(email("seed-2"));
  const engine = new MailSyncEngine(server, "e2e-account");
  await engine.sync();
  for (let i = 0; i < 600; i += 1) server.create(email(`message-${i}`));
  const result = await engine.sync();
  expect(result.pages).toBe(2);
  expect(server.emailChangesCalls).toBe(2);
  expect(server.emailGetCalls).toBe(2);
  expect(result.emails).toHaveLength(602);

  await page.goto("/");
  await page.evaluate((messages) => {
    window.dispatchEvent(new CustomEvent("stackalign:test-seed-messages", { detail: messages }));
  }, result.emails);
  await expect(page.locator(".message-row")).toHaveCount(602);
  await expect(page.locator(".count")).toHaveText("602");
});

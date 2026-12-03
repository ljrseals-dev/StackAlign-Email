import { test, expect, type Page } from "@playwright/test";

/** Real, stepped pointer drag. A single-jump `locator.dragTo` lets Chromium pick the wrong HTML5 drag source in this layout. */
async function dragBlock(page: Page, label: string) {
  const source = page.locator(".stackalign-block-palette button").filter({ hasText: label });
  const target = await page.locator(".stackalign-email-canvas").boundingBox();
  await source.hover();
  await page.mouse.down();
  await page.mouse.move(target!.x + target!.width / 2, target!.y + 200, { steps: 8 });
  await page.mouse.up();
}

test("editor adds heading and button, edits props and exports email HTML", async ({ page }) => {
  await page.goto("/marketing.html");
  await expect(page.getByText("Email canvas")).toBeVisible();
  await dragBlock(page, "Heading");
  await page.getByRole("button", { name: "Edit Heading" }).click();
  await page.getByLabel("Text", { exact: true }).fill("Welcome to StackAlign");
  await dragBlock(page, "Button");
  await page.getByRole("button", { name: "Edit Button" }).click();
  await page.getByLabel("Label", { exact: true }).fill("Explore now");
  await page.getByLabel("Destination URL").fill("https://example.com/explore");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export email HTML" }).click();
  const download = await downloadPromise;
  const path = await download.path();
  expect(path).toBeTruthy();
  const fs = await import("node:fs/promises");
  const html = await fs.readFile(path!, "utf8");
  expect(html).toContain("<table role=\"presentation\"");
  expect(html).toContain("Welcome to StackAlign");
  expect(html).toContain("href=\"https://example.com/explore\"");
});

test("undo and redo restore block commands", async ({ page }) => {
  await page.goto("/marketing.html");
  await page.locator(".stackalign-block-palette button").filter({ hasText: "Heading" }).click();
  await expect(page.getByRole("button", { name: "Edit Heading" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Edit Heading" })).toHaveCount(0);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(page.getByRole("button", { name: "Edit Heading" })).toBeVisible();
});

test("autosaves the current page to IndexedDB and restores it on reload", async ({ page }) => {
  await page.goto("/marketing.html");
  await page.getByLabel("Page title").fill("Autosave acceptance");
  await page.locator(".stackalign-block-palette button").filter({ hasText: "Heading" }).click();
  await page.getByLabel("Text", { exact: true }).fill("Persisted headline");
  await expect(page.getByRole("status").filter({ hasText: "Saved locally" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Page title")).toHaveValue("Autosave acceptance");
  await expect(page.getByText("Persisted headline")).toBeVisible();
});

import { expect, test } from "@playwright/test";

test("a campaign scheduled 60 seconds ahead dispatches exactly once", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-02T12:00:00.000Z") });
  await page.goto("/marketing-campaign.html");
  await page.getByRole("button", { name: /Create campaign.*schedule \+60s/i }).click();
  await expect(page.getByTestId("campaign-status")).toContainText("Scheduled for 60 seconds");
  await page.clock.fastForward(60_000);
  await page.getByRole("button", { name: "Dispatch due campaign" }).click();
  await expect(page.getByTestId("send-count")).toHaveText("1");
  await expect(page.getByTestId("campaign-status")).toContainText("State: sent");
  await page.getByRole("button", { name: "Dispatch due campaign" }).click();
  await expect(page.getByTestId("send-count")).toHaveText("1");
  await expect(page.getByRole("alert")).toContainText("Only scheduled campaigns can dispatch");
});

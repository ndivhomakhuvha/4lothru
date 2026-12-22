import { expect, test } from "@playwright/test";

test("built-in /4lothru route shows releases and opens release guides", async ({ page }) => {
  await page.goto("http://localhost:3001/4lothru");

  await expect(page.getByRole("heading", { name: "Releases", exact: true })).toBeVisible();
  await expect(page.getByText("Select a release to open its guides for this environment")).toBeVisible();
  await expect(page.locator(".tg-viewer-guide")).toHaveCount(0);

  const release = page.locator('.tg-viewer-release-link[data-release="2026.08.26"]');
  await expect(release).toBeVisible();
  await release.click();

  const guide = page.locator('.tg-viewer-guide[data-guide-id="PAY-1245"]');
  await expect(guide).toBeVisible();
  await expect(guide).toContainText("Create a Payment");
  await expect(guide).toContainText("4 steps");

  await guide.click();
  await expect(page.getByRole("heading", { name: "Create a Payment" })).toBeVisible();
  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button", { name: "Start Test" }).click(),
  ]);
  expect(popup.url()).toMatch(/\/payments\/new\?.*trail=PAY-1245/);
  await expect(popup.locator(".tg-panel")).toBeVisible();
});

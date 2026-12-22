import { expect, test } from "@playwright/test";

test("built-in /4lothru route shows the standalone viewer UI and opens release guides", async ({ page }) => {
  await page.goto("http://localhost:3001/4lothru");

  await expect(page.getByRole("heading", { name: "Releases", exact: true })).toBeVisible();
  await expect(
    page.getByText("Select a release to open a guide inside the app and capture feature evidence automatically."),
  ).toBeVisible();
  await expect(page.locator('a[href="/g/2026.08.26/PAY-1245"]')).toHaveCount(0);

  const release = page.locator('a[href="/releases/2026.08.26"]');
  await expect(release).toBeVisible();
  await release.click();

  const feature = page.locator('a[href="/releases/2026.08.26/features/Payments"]');
  await expect(feature).toBeVisible();
  await feature.click();

  const guide = page.locator('a[href="/g/2026.08.26/PAY-1245"]');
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

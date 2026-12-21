import { expect, test } from "@playwright/test";

test("built-in /4lothru route shows the environment guide catalog", async ({ page }) => {
  await page.goto("http://localhost:3001/4lothru");

  await expect(page.getByRole("heading", { name: "Guides", exact: true })).toBeVisible();
  await expect(page.getByText("Showing guides deployed for this environment")).toBeVisible();

  const guide = page.locator('.tg-viewer-guide[data-guide-id="PAY-1245"]');
  await expect(guide).toBeVisible();
  await expect(guide).toContainText("Create a Payment");

  const href = await guide.getAttribute("href");
  const start = new URL(href!);
  expect(start.pathname).toBe("/payments/new");
  expect(start.searchParams.get("trail")).toBe("PAY-1245");
  expect(start.searchParams.get("release")).toBe("2026.08.26");

  await guide.click();
  await expect(page).toHaveURL(/\/payments\/new\?.*trail=PAY-1245/);
  await expect(page.locator(".tg-panel")).toBeVisible();
});

import { expect, test } from "@playwright/test";

test("merchant recovers an uncertain payment without a duplicate order", async ({ page }) => {
  await page.goto("/");

  await page.getByLabel("MERCHANT API KEY").fill("replaycart-demo-key");
  await page.getByRole("button", { name: "OPEN CONSOLE" }).click();
  await expect(page.getByText("NORTHLINE GOODS / SIMULATION")).toBeVisible();
  await page.getByRole("radio", { name: "Timeout after capture" }).check();
  await page.getByRole("button", { name: "SUBMIT CHECKOUT" }).click();

  await expect(page.getByText("PAYMENT OUTCOME UNKNOWN")).toBeVisible();
  await expect(page.getByText("1 recorded operations")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /payment unknown starter mug/i }),
  ).toBeVisible();

  await page.getByRole("button", { name: "RETRY SAME REQUEST" }).click();

  await expect(
    page.getByText("Original result recovered. No duplicate order created."),
  ).toBeVisible();
  await expect(page.getByText("1 recorded operations")).toBeVisible();
  await expect(page.getByRole("button", { name: /paid starter mug/i })).toBeVisible();
  await expect(page.getByText("payment.recovered")).toBeVisible();
});


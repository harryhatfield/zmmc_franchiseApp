import { expect, test } from "@playwright/test";

test("login page renders with a labelled email field", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
});

test("signed out visitors are sent to login", async ({ page }) => {
  for (const path of ["/dashboard", "/admin"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }
});

test("invalid email shows an error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email address").fill("not-an-email");
  await page.getByRole("button", { name: "Email me a sign in link" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
});

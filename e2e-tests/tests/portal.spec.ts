import { test, expect } from "@playwright/test";

test.describe("Event portal (real browser)", () => {
  test("home page offers participant and organizer/admin access", async ({ page }) => {
    await page.goto("/portal");

    await expect(page.getByRole("heading", { name: "Event Portal" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Participant Access" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Organizer & Admin/ })).toBeVisible();
  });

  test("blank login form is not submitted", async ({ page }) => {
    const loginRequests: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("/api/auth/login")) loginRequests.push(req.url());
    });

    await page.goto("/portal");
    await page.getByRole("button", { name: /Organizer & Admin/ }).click();
    await expect(page.getByRole("heading", { name: "Dashboard Access" })).toBeVisible();

    await page.getByRole("button", { name: "Login to Dashboard" }).click();

    // The browser blocks the empty form: still on the login screen, no request sent.
    await expect(page.getByRole("heading", { name: "Dashboard Access" })).toBeVisible();
    await expect(page.getByLabel("Email Address")).toHaveJSProperty("validity.valid", false);
    expect(loginRequests).toHaveLength(0);
  });

  test("signed-out visitor cannot open the organizer or admin pages", async ({ page }) => {
    await page.goto("/events");
    await expect(page.getByRole("heading", { name: "This page is for event organizers" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Go to login" })).toBeVisible();

    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "This page is for admins" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Go to login" })).toBeVisible();
  });

  test("event link opens the join form and rejects a badly formed email", async ({ page }) => {
    // No backend is running in this test, so answer the event-name lookup ourselves.
    await page.route("**/api/auth/events/**", (route) =>
      route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "Event not found" }) })
    );
    await page.goto("/portal?event=demo-event");

    await expect(page.getByRole("heading", { name: "Join Gallery" })).toBeVisible();
    await page.getByLabel("Full Name").fill("Test Guest");
    await page.getByLabel("Email Address").fill("not-an-email");
    await page.getByRole("button", { name: "Enter Event" }).click();

    // Still on the join form, because the email is invalid.
    await expect(page.getByRole("heading", { name: "Join Gallery" })).toBeVisible();
    await expect(page.getByLabel("Email Address")).toHaveJSProperty("validity.valid", false);
  });
});

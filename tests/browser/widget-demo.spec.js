import { test, expect } from "@playwright/test";

test.describe("Widget Placement Preview & CSP Verification (/widget-demo/)", () => {
  test("1. /widget-demo/ loads with strict CSP, zero console errors, and zero CSP violations", async ({ page }) => {
    const consoleErrors = [];
    const cspViolations = [];
    const pageErrors = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
        if (msg.text().includes("Content Security Policy")) {
          cspViolations.push(msg.text());
        }
      }
    });
    page.on("pageerror", (err) => pageErrors.push(String(err)));

    const response = await page.goto("/widget-demo/", { waitUntil: "networkidle" });
    expect(response.status()).toBe(200);

    const cspHeader = response.headers()["content-security-policy"];
    expect(cspHeader).toBeDefined();
    const scriptSrcMatch = cspHeader.match(/script-src\s+([^;]+)/);
    expect(scriptSrcMatch).toBeTruthy();
    expect(scriptSrcMatch[1]).not.toContain("'unsafe-inline'");
    expect(cspHeader).toContain("script-src-attr 'none'");

    await expect(page.locator("body")).toHaveAttribute("data-page", "widget-demo");
    await expect(page.getByText(/Live Widget Placement Preview/i).first()).toBeVisible();
    await expect(page.locator("#sg-widget-launcher")).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(cspViolations).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("2. clicking floating launcher opens drawer, shows honest Demo badge, and focuses input", async ({ page }) => {
    await page.goto("/widget-demo/", { waitUntil: "networkidle" });

    const launcher = page.locator("#sg-widget-launcher");
    const drawer = page.locator("#sg-widget-drawer");
    const input = page.locator("#sg-widget-input");

    await expect(launcher).toHaveAttribute("aria-expanded", "false");
    await expect(drawer).toBeHidden();

    await launcher.click();

    await expect(launcher).toHaveAttribute("aria-expanded", "true");
    await expect(drawer).toBeVisible();
    await expect(page.locator("#sg-widget-mode-badge")).toHaveText("Demo");
    await expect(input).toBeEnabled();
    await expect(input).toBeFocused();
  });

  test("3. clicking starter chip triggers POST /session + POST /chat and renders sanitized reply", async ({ page }) => {
    const requests = [];
    page.on("request", (req) => {
      if (req.method() === "POST" && (req.url().endsWith("/session") || req.url().endsWith("/chat"))) {
        requests.push(new URL(req.url()).pathname);
      }
    });

    await page.goto("/widget-demo/", { waitUntil: "networkidle" });
    await page.locator("#sg-widget-launcher").click();
    await expect(page.locator("#sg-widget-input")).toBeEnabled();

    const firstChip = page.locator(".sg-widget-chip").first();
    await expect(firstChip).toBeEnabled();
    await firstChip.click();

    const messages = page.locator("#sg-widget-messages");
    await expect(messages).toContainText("refunds are processed within 3 business days");

    expect(requests).toContain("/session");
    expect(requests).toContain("/chat");

    // Verify no executable script tag inside rendered transcript
    const scriptCount = await page.locator("#sg-widget-messages script").count();
    expect(scriptCount).toBe(0);
  });

  test("4. Reset clears thread cleanly and Escape closes drawer returning focus to launcher", async ({ page }) => {
    await page.goto("/widget-demo/", { waitUntil: "networkidle" });

    const launcher = page.locator("#sg-widget-launcher");
    const drawer = page.locator("#sg-widget-drawer");
    const input = page.locator("#sg-widget-input");
    const messages = page.locator("#sg-widget-messages");

    await launcher.click();
    await expect(input).toBeEnabled();

    await input.fill("What are your operating hours?");
    await page.locator("#sg-widget-send").click();
    await expect(messages).toContainText("[Demo]");
    await expect(messages.locator(".sg-widget-msg-user")).toHaveCount(1);
    await expect(messages.locator(".sg-widget-msg-ai:not([data-sg-loading])")).toHaveCount(2);

    // Reset clears user thread back to welcome message only
    await page.locator("#sg-widget-reset").click();
    await expect(messages.locator(".sg-widget-msg-user")).toHaveCount(0);
    await expect(messages.locator(".sg-widget-msg-ai:not([data-sg-loading])")).toHaveCount(1);
    await expect(messages).toContainText("Welcome to the SupportGenius AI demonstration");
    await expect(input).toBeEnabled();

    // Escape closes drawer and returns focus to launcher
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(launcher).toHaveAttribute("aria-expanded", "false");
    await expect(launcher).toBeFocused();
  });

  test("5. clicking Copy Snippet works with accessible feedback and zero CSP errors", async ({ page }) => {
    const consoleErrors = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto("/widget-demo/", { waitUntil: "networkidle" });

    const copyBtn = page.locator("#copy-snippet-btn");
    const status = page.locator("#copy-snippet-status");

    await expect(page.locator("#integration-snippet-code")).toContainText(
      '<script src="https://supportgenius-ai.onrender.com/widget.js" defer></script>'
    );

    await copyBtn.click();
    await expect(status).not.toHaveText("");
    expect(consoleErrors).toEqual([]);
  });

  test("6. mobile viewport (390x844) renders with zero horizontal overflow closed and open", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/widget-demo/", { waitUntil: "networkidle" });

    const closedOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth;
    });
    expect(closedOverflow).toBe(false);

    await page.locator("#sg-widget-launcher").click();
    await expect(page.locator("#sg-widget-drawer")).toBeVisible();

    const openOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth;
    });
    expect(openOverflow).toBe(false);
  });

  test("7. secondary navigation links from / and /console/ reach /widget-demo/", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const homeWidgetLink = page.locator('a[href="/widget-demo/"]').first();
    await expect(homeWidgetLink).toBeVisible();
    await homeWidgetLink.click();
    await page.waitForURL("**/widget-demo/");
    await expect(page.locator("#sg-widget-launcher")).toBeVisible();

    await page.goto("/console/", { waitUntil: "networkidle" });
    const consoleWidgetLink = page.locator('.rail-actions a[href="/widget-demo/"]');
    await expect(consoleWidgetLink).toBeVisible();
    await consoleWidgetLink.click();
    await page.waitForURL("**/widget-demo/");
    await expect(page.locator("#sg-widget-launcher")).toBeVisible();
  });
});

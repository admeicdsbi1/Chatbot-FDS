import { test, expect, type Page } from "@playwright/test";

// The Nidaan shell on every module page: one nav, a page head, nothing wider than the screen.
const PAGES: [string, string][] = [
  ["/troubleshoot", "Troubleshooting"],
  ["/simulator", "Fault-finding practice"],
  ["/cai", "CAI explainer"],
  ["/parts", "Component cards"],
  ["/parts/VB-1.7", "Vacuum circuit breaker"],
  ["/login", "Log in to Nidaan"],
];
const MODULES = ["Home", "Ask", "Troubleshoot", "Practice", "Cases", "CAI", "Components", "3D coach", "Library"];

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const asAdmin = (page: Page) => page.addInitScript(() =>   // on every load, until the tab is marked as staff
  sessionStorage.getItem("staff") || localStorage.setItem("cma.v1.nidaan.session", JSON.stringify({ token: "admin.9999999999.x", role: "admin", expires: 9999999999 })));

for (const [url, title] of PAGES) {
  test(`${url}: the nav, its title, and nothing wider than the screen`, async ({ page, browser }) => {
    await page.goto(url);
    await expect(page.locator("[data-nidaan-nav]")).toBeVisible();
    await expect(page.locator("h1")).toHaveText(title);
    expect(await noSideScroll(page), "desktop").toBe(true);
    await page.setViewportSize({ width: 1024, height: 700 });   // the narrowest screen with the full bar
    expect(await noSideScroll(page), "small laptop").toBe(true);
    const bar = page.locator("[data-nidaan-nav] > div").first();
    expect(await bar.evaluate((e) => e.scrollWidth <= e.clientWidth), "the bar fits").toBe(true);

    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    const phone = await ctx.newPage();
    await phone.goto(url);
    await expect(phone.locator("h1")).toHaveText(title);
    expect(await noSideScroll(phone), "phone").toBe(true);
    await ctx.close();
  });
}

test("module pages carry a page head with counts from the data", async ({ page }) => {
  await page.goto("/troubleshoot");
  const head = page.locator("[data-page-head]");
  await expect(head).toContainText("Troubleshoot");
  await expect(head.locator("[data-page-stats] li")).toHaveCount(3);
});

test("the chat's bar never wraps: the modules move into a menu", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/ask");
  const bar = page.locator("[data-nidaan-nav] > div").first();
  await expect(bar).toBeVisible();
  expect(await bar.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  expect(await bar.evaluate((e) => e.getBoundingClientRect().height)).toBeLessThanOrEqual(57);

  const btn = page.getByRole("button", { name: "Modules" });
  await btn.click();
  const menu = page.getByRole("menu");
  for (const m of MODULES) await expect(menu.getByRole("menuitem", { name: m, exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Site review" })).toBeVisible();   // admin only
  await expect(menu.getByRole("menuitem", { name: "Log out" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
});

test("an admin's links sit in the More menu; staff do not see it", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/parts");
  await page.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: "Site review" })).toHaveAttribute("href", "/review");
  await page.mouse.click(5, 400);   // a click elsewhere closes it
  await expect(page.getByRole("menu")).toBeHidden();

  await page.evaluate(() => { sessionStorage.setItem("staff", "1"); localStorage.removeItem("cma.v1.nidaan.session"); });
  await page.reload();
  await expect(page.locator("[data-nidaan-nav]")).toBeVisible();
  await expect(page.getByRole("button", { name: "More" })).toHaveCount(0);
});

test("the 3D viewer carries the Nidaan mark, home to the app", async ({ page }) => {
  await page.goto("/viewer/coach.html?coach=DTC");
  const home = page.getByRole("link", { name: "Nidaan home" });
  await expect(home).toHaveAttribute("href", "/");
  await expect(home).toHaveAttribute("target", "_top");
  await expect(home).toContainText("NIDAAN");
});

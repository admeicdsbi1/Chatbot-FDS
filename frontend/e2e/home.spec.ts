import { test, expect, type Page, type Route } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// The Nidaan landing at "/". The numbers it shows are checked against the data files themselves, and
// the 3D glimpse's links against the parts list the viewer uses; the API is mocked.
const data = (f: string) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", f), "utf8"));
const TS = data("troubleshoot.json"), CARDS = data("cards.json"), HERO = data("hero.json");
const PARTS: { part_id: string; coach_types: string[] }[] =
  JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "backend", "data", "parts.json"), "utf8"));
const SHOTS = path.join(__dirname, "..", "e2e-shots");
const HEALTH = { status: "ok", chunks: 4089, documents: 127, retrieval_mode: "embeddings", embedding_shape: [4089, 768] };

/** Mocks the API: health answers (or fails with `healthDown`); chat requests are recorded. */
async function mockApi(page: Page, { healthDown = false } = {}) {
  const chats: { question: string }[] = [];
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
  const json = (r: Route, body: unknown, status = 200) =>
    r.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
  await page.route("http://localhost:8000/api/**", async (r) => {
    const req = r.request(), key = `${req.method()} ${new URL(req.url()).pathname}`;
    if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    if (key === "GET /api/health") return healthDown ? json(r, { detail: "down" }, 503) : json(r, HEALTH);
    if (key === "POST /api/chat") {
      chats.push(JSON.parse(req.postData() || "{}"));
      return json(r, { answer: "Check the axle box temperature.", sources: "", lang: "en", retrieval_count: 1, sources_list: [], parts: [], related_cases: [] });
    }
    return json(r, { detail: "not mocked: " + key }, 404);
  });
  return chats;
}

test("every module tile and path step opens its page", async ({ page, request }) => {
  await mockApi(page);
  await page.goto("/");
  const want: Record<string, string> = {
    ask: "/ask", troubleshoot: "/troubleshoot", practice: "/simulator", cases: "/cases", cai: "/cai",
    components: "/parts", coach3d: "/viewer/coach.html", library: "/ask?library=1",
  };
  const tiles = page.locator("[data-module]");
  await expect(tiles).toHaveCount(Object.keys(want).length);
  for (const [key, href] of Object.entries(want)) {
    const tile = page.locator(`[data-module="${key}"]`);
    await expect(tile, key).toHaveAttribute("href", href);
    expect((await request.get(href)).status(), href).toBe(200);
  }
  await expect(page.locator('[data-module="coach3d"]')).toHaveAttribute("target", "_blank");   // a page of its own

  // the path's links answer too, and "Fix by the book" names a real procedure
  for (const a of await page.locator("[data-path-step]").all()) {
    const href = (await a.getAttribute("href"))!;
    expect((await request.get(href.split("#")[0])).status(), href).toBe(200);
    const hash = href.split("#")[1];
    if (hash) expect(TS.enroute.items.map((e: { id: string }) => `driver/${e.id}`), href).toContain(hash);
  }

  // the library tile opens the reference library over the chat
  await page.locator('[data-module="library"]').click();
  await page.waitForURL("**/ask?library=1");
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("3D glimpse: its pictures load and every link opens the viewer at a real part", async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });   // the views take turns on a timer: hold still what is checked
  await mockApi(page);
  await page.goto("/");
  const g = page.locator("[data-glimpse]");
  await expect(g).toBeVisible();
  const first = page.locator(`[data-glimpse-img="${HERO.views[0].id}"]`);
  await expect.poll(() => first.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  await page.screenshot({ path: path.join(SHOTS, "home.png") });

  for (const v of HERO.views) {
    for (const f of [`/hero/${v.id}.webp`, `/hero/${v.id}-sm.webp`]) expect((await request.get(f)).status(), f).toBe(200);
    await page.getByRole("tab", { name: v.title }).click();
    await expect(g).toHaveAttribute("data-glimpse", v.id);
    await expect(page.getByRole("tab", { name: v.title })).toHaveAttribute("aria-selected", "true");
    // anywhere on the picture, and the button, open the viewer at the view shown
    await expect(page.locator("[data-glimpse-open]")).toHaveAttribute("href", `/viewer/coach.html?${v.q}`);
    await expect(page.locator("[data-glimpse-button]")).toHaveAttribute("href", `/viewer/coach.html?${v.q}`);
    const coach = new URLSearchParams(v.q).get("coach")!;
    expect(v.callouts.length, v.id).toBeGreaterThan(0);
    for (const c of v.callouts) {
      const part = PARTS.find((p) => p.part_id === c.code);
      expect(part, `${v.id} ${c.code}`).toBeTruthy();
      expect(part!.coach_types, `${v.id} ${c.code}`).toContain(coach);
      expect(c.x > 0 && c.x < 1 && c.y > 0 && c.y < 1, `${v.id} ${c.code} on the picture`).toBe(true);
      await expect(page.locator(`[data-callout="${c.code}"]`)).toHaveAttribute("href", `/viewer/coach.html?coach=${coach}&part=${c.code}`);
    }
  }

  // a click opens the viewer in a new tab, at the view shown (the viewer itself is not loaded here)
  await page.context().route("**/viewer/coach.html*", (r) => r.fulfill({ contentType: "text/html", body: "<p>viewer</p>" }));
  const [tab] = await Promise.all([page.context().waitForEvent("page"), page.locator("[data-glimpse-button]").click()]);
  expect(tab.url()).toContain(`/viewer/coach.html?${HERO.views.at(-1).q}`);
});

test("readout: the numbers are the data files' own, the KB size the API's", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  const want: Record<string, number> = {
    docs: HEALTH.documents, passages: HEALTH.chunks,
    procedures: TS.enroute.items.length,
    scenes: TS.enroute.items.filter((e: { ddu?: unknown }) => e.ddu).length,
    tables: TS.groups.length,
    cards: Object.keys(CARDS.cards).length,
  };
  await expect(page.locator("[data-readout-item]")).toHaveCount(Object.keys(want).length);
  for (const [key, v] of Object.entries(want))
    await expect(page.locator(`[data-readout-item="${key}"]`), key).toHaveAttribute("data-value", String(v));
  await expect(page.locator('[data-readout-item="passages"]')).toContainText("4,089");
});

test("readout: with the API asleep the KB's two numbers are left out, not shown empty", async ({ page }) => {
  await mockApi(page, { healthDown: true });
  await page.goto("/");
  await expect(page.locator('[data-readout-item="procedures"]')).toBeVisible();
  await expect(page.locator('[data-readout-item="docs"]')).toHaveCount(0);
  await expect(page.locator('[data-readout-item="passages"]')).toHaveCount(0);
  await expect(page.locator("[data-readout-item]")).toHaveCount(4);
});

test("the Ask box opens the chat and sends the question at once", async ({ page }) => {
  const chats = await mockApi(page);
  await page.goto("/");
  const q = "Axle box running hot on C4";
  await page.locator("[data-home-ask] input").fill(q);
  await page.locator("[data-home-ask] button[type=submit]").click();
  await page.waitForURL((u) => u.pathname === "/ask" && u.searchParams.get("ask") === q && u.searchParams.get("send") === "1");
  await expect(page.getByText("Check the axle box temperature.")).toBeVisible();
  expect(chats.map((c) => c.question)).toEqual([q]);   // sent once

  // an example question does the same
  await page.goto("/");
  const ex = page.locator("[data-home-example]").first();
  const text = (await ex.textContent())!.trim();
  await ex.click();
  await page.waitForURL("**/ask?**");
  await expect.poll(() => chats.length).toBe(2);
  expect(chats[1].question).toBe(text);
});

test("old chat links at / go on to /ask with their query", async ({ page }) => {
  await mockApi(page);
  await page.goto("/?ask=axle%20box%20hot");
  await page.waitForURL((u) => u.pathname === "/ask");
  expect(new URL(page.url()).searchParams.get("ask")).toBe("axle box hot");
  await expect(page.getByPlaceholder("Ask a maintenance question…")).toHaveValue("axle box hot");   // filled, not sent

  await page.goto("/?case=VB-CASE-2026-901&step=s2&coach=MC");
  await page.waitForURL((u) => u.pathname === "/ask");
  const sp = new URL(page.url()).searchParams;
  expect([sp.get("case"), sp.get("step"), sp.get("coach")]).toEqual(["VB-CASE-2026-901", "s2", "MC"]);
});

test("phone: bottom tabs, no sideways scroll", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await mockApi(page);
  await page.goto("/");
  const tabs = page.locator("#nidaan-tabs");
  await expect(tabs).toBeVisible();
  for (const a of await tabs.locator("a, button").all()) {
    const b = (await a.boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(44);   // gloved hands
  }
  await expect(page.locator("[data-glimpse]")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  // the readout swipes inside itself instead of widening the page
  await page.locator("[data-readout]").scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await ctx.close();
});

test("desktop: the top bar, no bottom tabs", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.locator("#nidaan-tabs")).toBeHidden();
  await expect(page.getByRole("link", { name: "Troubleshoot", exact: true }).first()).toBeVisible();
});

test("reduced motion: the glimpse holds still and nothing keeps moving", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockApi(page);
  await page.goto("/");
  const g = page.locator("[data-glimpse]");
  await expect(g).toHaveAttribute("data-still", "true");
  await expect(page.locator(".animate-drift, .animate-scan")).toHaveCount(0);
  await page.waitForTimeout(8000);   // past one view's time
  await expect(g).toHaveAttribute("data-glimpse", HERO.views[0].id);
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
  expect(running).toBe(0);
});

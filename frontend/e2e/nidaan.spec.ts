import { test, expect, type Page, type Route } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// UI smoke tests for Nidaan. The API is mocked from the sample case (the backend has
// its own tests, backend/test_nidaan.py); the 3D viewer and the PDF sheet are real.
const root = path.join(__dirname, "..", "..", "backend");
const SAMPLE = JSON.parse(fs.readFileSync(path.join(root, "test_fixtures", "case_sample.json"), "utf8"));
const PARTS = JSON.parse(fs.readFileSync(path.join(root, "data", "parts.json"), "utf8"));
const DOC_ID = SAMPLE.references[0].doc_id;
const DOC_URL = JSON.parse(fs.readFileSync(path.join(root, "data", "documents.json"), "utf8"))
  .find((d: { doc_id: string }) => d.doc_id === DOC_ID).download_url;
const SHOTS = path.join(__dirname, "..", "e2e-shots");
const ID = SAMPLE.case_id;

type Handler = (route: Route, url: URL) => unknown;
async function mockApi(page: Page, role: "staff" | "admin", extra: Record<string, Handler> = {}) {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
  const detail = (version: number, status: string) =>
    ({ version, status, published_at: null, case: SAMPLE, media: {}, docs: { [DOC_ID]: DOC_URL } });
  await page.route("http://localhost:8000/api/**", async (route) => {
    const url = new URL(route.request().url()), key = `${route.request().method()} ${url.pathname}`;
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (extra[key]) return extra[key](route, url);
    if (key === "POST /api/auth/login")
      return json(route, { token: `${role}.9999999999.x`, role, expires: 9999999999 });
    if (key === "GET /api/cases") return json(route, { cases: [{ version: 1, published_at: "2026-12-17", case: SAMPLE }] });
    if (key === "GET /api/parts") return json(route, { parts: PARTS });
    if (key === `GET /api/cases/${ID}`) {
      const v = url.searchParams.get("version");
      return json(route, v ? detail(+v, "draft") : detail(1, "published"));
    }
    return json(route, { detail: "not mocked: " + key }, 404);
  });
  return { json };
}

async function logIn(page: Page, start: string) {
  await page.goto(start);
  await page.waitForURL(/\/login\?next=/);
  await page.getByLabel("Password").fill("pw");
  await page.getByRole("button", { name: "Log in" }).click();
}

test("library -> case -> step 3 -> open reference at its page", async ({ page }) => {
  await mockApi(page, "staff");
  await logIn(page, "/cases");
  await page.waitForURL("**/cases");

  // rake heat-map: C4 has the case; filtering by C5 empties the list
  await expect(page.locator(`[data-case="${ID}"]`)).toBeVisible();
  await page.getByRole("button", { name: /^C5/ }).first().click();
  await expect(page.getByText("No case matches these filters.")).toBeVisible();
  await page.getByRole("button", { name: /^C4/ }).first().click();
  await expect(page.locator(`[data-case="${ID}"]`)).toBeVisible();
  await expect(page.locator(`[data-case="${ID}"]`)).toContainText("VB-5.8 Axle boxes");
  await page.screenshot({ path: path.join(SHOTS, "nidaan-library.png") });

  await page.locator(`[data-case="${ID}"]`).click();
  await page.waitForURL(`**/cases/${ID}`);
  await expect(page.getByRole("heading", { name: SAMPLE.title })).toBeVisible();
  const viewer = page.frameLocator('iframe[title="3D coach view"]');
  await expect(viewer.locator("#gl")).toBeVisible({ timeout: 60_000 });

  // keyboard to step 3
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("heading", { level: 2, name: SAMPLE.steps[2].title })).toBeVisible();
  await expect(page.locator('[aria-current="step"]')).toContainText("3.");

  // location strip: C4 selected, bogie 2 axle 3 L red, the ok wheelset green on both sides
  await expect(page.locator('[data-cell="B2-A3-L"]')).toHaveAttribute("data-tone", "fault");
  await expect(page.locator('[data-cell="B2-A3-R"]')).toHaveAttribute("data-tone", "ok");
  await expect(page.locator('[data-cell="B1-A1-L"]')).toHaveAttribute("data-tone", "");
  // the 3D view followed: bogie camera, red axle box
  const frame = page.frame({ url: /coach\.html/ })!;
  await frame.waitForFunction(() => (window as any).__coach.state.preset === "bogie"
    && [...(window as any).__vb.tint.values()].includes("fault"));
  await frame.waitForFunction(() => Math.abs((window as any).__coach.cam.dist - (window as any).__coach.cam.tDist) < 0.05);
  await page.screenshot({ path: path.join(SHOTS, "nidaan-player-step3.png") });

  // the cited RDSO letter opens beside the case at its page
  await page.getByRole("button", { name: "p.1" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText(SAMPLE.references[0].title);
  await expect(sheet.locator("iframe")).toHaveAttribute("src", `${DOC_URL}#page=1`);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  // analysis at the bottom
  await expect(page.getByText("5-why chain")).toBeVisible();
  await expect(page.locator('[data-m="machine"]')).toContainText("Sample");
});

test("print view lays every step out in sequence", async ({ page }) => {
  await mockApi(page, "staff");
  await logIn(page, `/cases/${ID}/print`);
  await page.waitForURL(`**/cases/${ID}/print`);
  for (const s of SAMPLE.steps) await expect(page.getByRole("heading", { name: s.title })).toBeVisible();
  await expect(page.getByText("Fishbone (6M)")).toBeVisible();
  await expect(page.locator('[data-ref="R1"]').first()).toContainText("p.1");
  await page.screenshot({ path: path.join(SHOTS, "nidaan-print.png"), fullPage: true });
});

test("admin: problems with their path, then preview and publish", async ({ page }) => {
  let uploads = 0, published = "";
  const { json } = await mockApi(page, "admin", {
    "GET /api/admin/cases": (r) => json(r, { versions: [{ id: ID, version: 1, status: "published", created_by: "admin", published_at: "2026-12-17" }] }),
    "POST /api/admin/cases": (r) => ++uploads === 1
      ? json(r, { errors: [{ path: "$.incident.coach_position", message: "C3 is TC in the standard formation, not MC" }] }, 422)
      : json(r, { case_id: ID, version: 2, publish_errors: [] }),
    [`POST /api/admin/cases/${ID}/2/publish`]: (r) => { published = "v2"; return json(r, { status: "published" }); },
  });
  await logIn(page, "/admin/cases");
  await page.waitForURL("**/admin/cases");
  const file = { name: "case.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(SAMPLE)) };

  await page.locator('input[type="file"]').setInputFiles(file);
  const alert = page.locator('section[role="alert"]');
  await expect(alert).toContainText("1 problem to fix");
  await expect(alert).toContainText("$.incident.coach_position");

  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(page.getByText(`Saved ${ID} as draft v2.`)).toBeVisible();
  await expect(page.getByText(`${ID} v2 · Draft`)).toBeVisible();
  await expect(page.getByRole("heading", { name: SAMPLE.title })).toBeVisible();   // the player, as staff will see it
  await page.getByRole("button", { name: "Publish" }).first().click();
  await expect(page.getByText("Published.")).toBeVisible();
  expect(published).toBe("v2");
});

test("phone: the player stacks and the 3D slot shows the notice", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile" });
  const page = await ctx.newPage();
  await mockApi(page, "staff");
  await logIn(page, `/cases/${ID}`);
  await page.waitForURL(`**/cases/${ID}`);
  await expect(page.frameLocator('iframe[title="3D coach view"]').locator("#nomob")).toBeVisible();
  await expect.poll(async () => (await page.locator('iframe[title="3D coach view"]').boundingBox())!.height).toBeLessThan(140);
  await expect(page.locator('[data-cell="B2-A3-L"]')).toHaveAttribute("data-tone", "suspect");   // step 1
  await page.screenshot({ path: path.join(SHOTS, "nidaan-phone.png"), fullPage: true });
  await ctx.close();
});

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
      ? json(r, { errors: [{ path: "$.incident.coach_position", message: "C3 is TC in the VB-16 formation, not MC" }] }, 422)
      : json(r, { case_id: ID, version: 2 }),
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

test("admin: a draft can be deleted after a confirmation, a published version cannot", async ({ page }) => {
  let rows = [
    { id: ID, version: 1, status: "draft", created_by: "admin", published_at: null },
    { id: ID, version: 2, status: "published", created_by: "admin", published_at: "2026-12-23" },
  ];
  let deletes = 0;
  const { json } = await mockApi(page, "admin", {
    "GET /api/admin/cases": (r) => json(r, { versions: rows }),
    [`DELETE /api/admin/cases/${ID}/1`]: (r) => { deletes++; rows = rows.slice(1); return json(r, { status: "deleted" }); },
  });
  await logIn(page, "/admin/cases");
  const del = page.getByRole("button", { name: "Delete" });
  await expect(del).toHaveCount(1);   // the draft's row only
  await page.screenshot({ path: path.join(SHOTS, "nidaan-admin-delete.png") });

  page.once("dialog", (d) => d.dismiss());
  await del.click();
  expect(deletes).toBe(0);

  page.once("dialog", (d) => d.accept());
  await del.click();
  await expect(page.getByText(`Deleted the draft ${ID} v1.`)).toBeVisible();
  await expect(del).toHaveCount(0);
  expect(deletes).toBe(1);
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

// ---- Phase 4: chatbot <-> Nidaan ----
const CHAT_ANSWER = (bodies: any[]) => (r: Route) => {
  bodies.push({ body: JSON.parse(r.request().postData() || "{}"), auth: r.request().headers()["authorization"] || "" });
  return r.fulfill({
    status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" },
    body: JSON.stringify({
      answer: "Check the axle box temperature as per the RDSO letter.", sources: "", lang: "en", retrieval_count: 2,
      sources_list: [
        { doc_id: DOC_ID, title: "RDSO: Monitoring of Vibration and Temperature of CTRB", section: "Para 2", clause: "", page: 1,
          letter_no: "MC/CTRB/VB/Defects", issue_date: "2026-03-06", date_label: "06.03.2026", ref: "MC/CTRB/VB/Defects, dt. 06.03.2026",
          coach_type: ["Vande Bharat"], oem: "", url: `${DOC_URL}#page=1` },
        { doc_id: "VB-CASE-2026-901", title: "Case study VB-CASE-2026-901: axle box hot", section: "Analysis", clause: "", page: "",
          letter_no: "", issue_date: "2026-01-01", date_label: "", ref: "", coach_type: ["Vande Bharat"], oem: "", url: "/cases/VB-CASE-2026-901" },
      ],
      parts: [{ part_id: "VB-5.8", name: "Axle boxes with wheel-slide-protection sensors", layer: 5, coach_types: ["DTC", "MC", "TC", "NDTC"], related: 1 }],
      related_cases: [{ case_id: "VB-CASE-2026-901", title: "SAMPLE: axle box hot at a second depot", depot: "Other Depot", date: "2026-01-01", parts: ["VB-5.8"] }],
    }),
  });
};

test("chat: citations open at their page, part chips and similar incidents", async ({ page }) => {
  const bodies: any[] = [], errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));   // e.g. a hydration mismatch
  await mockApi(page, "staff", { "POST /api/chat": CHAT_ANSWER(bodies) });
  await logIn(page, "/cases");            // a Nidaan login on this device
  await page.waitForURL("**/cases");
  await page.goto("/ask");
  await page.getByPlaceholder("Ask a maintenance question…").fill("Vande Bharat axle box temperature high");
  await page.keyboard.press("Enter");

  await expect(page.getByText("Check the axle box temperature")).toBeVisible();
  expect(bodies[0].auth).toMatch(/^Bearer staff\./);                  // logged in -> case studies allowed
  expect(bodies[0].body.case).toBeUndefined();

  // library citation -> side sheet at the cited page; case-study citation -> its case page
  await page.getByRole("button", { name: /RDSO: Monitoring of Vibration/ }).click();
  await expect(page.getByRole("dialog").locator("iframe")).toHaveAttribute("src", `${DOC_URL}#page=1`);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: /Case study VB-CASE-2026-901/ })).toHaveAttribute("href", "/cases/VB-CASE-2026-901");

  const chip = page.locator('[data-part="VB-5.8"]');
  await expect(chip).toContainText("VB-5.8 Axle boxes");
  await expect(chip.getByRole("link", { name: "Show location" })).toHaveAttribute("href", /coach\.html\?coach=MC&part=VB-5\.8&cam=bogie&hl=VB-5\.8:info/);
  await expect(page.getByText("Similar incidents at other depots")).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, "nidaan-chat-answer.png"), fullPage: true });

  // the chip's related cases open the library filtered to that part
  await chip.getByRole("link", { name: "Related cases (1)" }).click();
  await page.waitForURL("**/cases?part=VB-5.8");
  await expect(page.getByLabel("Part ID")).toHaveValue("VB-5.8");
  expect(errors).toEqual([]);
});

test("player: Ask about this opens the chat with the case and follows the step", async ({ page }) => {
  const bodies: any[] = [];
  await mockApi(page, "staff", { "POST /api/chat": CHAT_ANSWER(bodies) });
  await logIn(page, `/cases/${ID}`);
  await page.waitForURL(`**/cases/${ID}`);
  await page.getByRole("button", { name: "Ask about this" }).click();
  const drawer = page.getByRole("dialog", { name: "Ask the maintenance assistant" });
  await expect(drawer.locator("iframe")).toHaveAttribute("src", `/ask?case=${ID}&step=s1&parts=VB-5.8&coach=MC`);
  const chat = page.frameLocator('iframe[title="Ask the maintenance assistant"]');
  await expect(chat.getByText(`Asking about case ${ID} · step s1`)).toBeVisible({ timeout: 60_000 });

  await page.getByRole("button", { name: "Next", exact: true }).click();   // step 2 while the chat is open
  await expect(chat.getByText(`Asking about case ${ID} · step s2`)).toBeVisible();
  await chat.getByPlaceholder("Ask a maintenance question…").fill("CTRB temperature high on C4");
  await chat.getByPlaceholder("Ask a maintenance question…").press("Enter");
  await expect(chat.getByText("Check the axle box temperature")).toBeVisible();
  expect(bodies[0].body.case).toEqual({ case_id: ID, step_id: "s2", part_ids: ["VB-5.31", "VB-5.8"], coach_type: "MC" });
  await page.screenshot({ path: path.join(SHOTS, "nidaan-ask-drawer.png") });
});

test("a Namo Bharat case: tagged in the library, played without the 3D coach or rake strip", async ({ page }) => {
  const nb = { ...SAMPLE, incident: { ...SAMPLE.incident, formation: "NBRR" } };
  const { json } = await mockApi(page, "staff", {
    "GET /api/cases": (r) => json(r, { cases: [{ version: 1, published_at: "2026-12-17", case: nb }] }),
    [`GET /api/cases/${ID}`]: (r) => json(r, { version: 1, status: "published", published_at: null, case: nb, media: {}, docs: { [DOC_ID]: DOC_URL } }),
  });
  await logIn(page, "/cases");
  await page.waitForURL("**/cases");
  const card = page.locator(`[data-case="${ID}"]`);
  await expect(card.locator("[data-nbrr]")).toHaveText("Namo Bharat");
  await page.getByRole("button", { name: /^C4/ }).first().click();   // not on the Vande Bharat strip
  await expect(page.getByText("No case matches these filters.")).toBeVisible();

  await page.goto(`/cases/${ID}`);
  await expect(page.locator("[data-no-viewer]")).toContainText("A Namo Bharat case");
  await expect(page.locator('iframe[title="3D coach view"]')).toHaveCount(0);
  await expect(page.locator("[data-bogie]")).toHaveCount(0);
  await expect(page.getByText("C4 · MC · Namo Bharat")).toBeVisible();
});

test("a case seen before opens from this device while the server is slow, and logging out forgets it", async ({ page }) => {
  await mockApi(page, "staff");
  await logIn(page, "/cases");
  await page.waitForURL("**/cases");
  await expect(page.locator(`[data-case="${ID}"]`)).toBeVisible();
  await page.unrouteAll();
  await page.route("http://localhost:8000/api/**", () => { /* no answer yet */ });
  await page.reload();
  await expect(page.locator(`[data-case="${ID}"]`)).toBeVisible();
  await page.locator(`[data-case="${ID}"]`).click();
  await page.waitForURL(`**/cases/${ID}`);
  await expect(page.getByRole("heading", { name: SAMPLE.steps[0].title })).toBeVisible();

  const kept = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("cma.v1.nidaan.kept.")).length);
  expect(await kept()).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Log out" }).first().click();
  await page.waitForURL("**/login");
  expect(await kept()).toBe(0);
});

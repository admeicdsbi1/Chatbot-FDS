import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// The committed card data, so the tests follow it when the library changes.
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "cards.json"), "utf8"));
const INDEX = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "public", "viewer", "cards-index.json"), "utf8"));
const PARTS: { part_id: string; coach_types: string[] }[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "..", "backend", "data", "parts.json"), "utf8"));
const PANTO = DATA.cards["VB-1.6"];

// Globals of the viewer page, referenced inside page.evaluate callbacks.
declare const COMPONENTS: { id: string; code: string }[];
const SCHED = DATA.docs[DATA.schedule_doc];

test("the index lists every card by where it sits on the coach", async ({ page }) => {
  await page.goto("/parts");
  await expect(page.locator("[data-card-link]")).toHaveCount(Object.keys(DATA.cards).length);
  await expect(page.locator("h2").first()).toHaveText("Roof and air-conditioning");
  await page.locator('[data-card-link="VB-1.6"]').click();
  await expect(page).toHaveURL(/\/parts\/VB-1\.6$/);
  await expect(page.locator("h1")).toHaveText("Pantograph");
});

test("a card explains the part and credits where the basics come from", async ({ page }) => {
  await page.goto("/parts/VB-1.6");
  await expect(page.getByText(PANTO.what)).toBeVisible();
  const cite = page.locator("[data-basics-cite]");
  await expect(cite).toContainText("Introductory Handbook on Train-18");
  await expect(cite).toContainText("pp. 14, 28, 37, 57");
  await expect(cite.locator("a", { hasText: "Pantograph (transport)" })).toHaveAttribute("href", "https://en.wikipedia.org/wiki/Pantograph_(transport)");
  await expect(page.locator("footer")).toContainText("CC BY-SA 4.0");
  // no institution other than the document authors is named
  await expect(page.locator("main")).not.toContainText(/IRIMEE|Gati Shakti/i);
});

test("the schedule shows each make's activities, filtered by schedule, each with its page", async ({ page }) => {
  await page.goto("/parts/VB-1.6");
  const groups = page.locator("#schedule [data-group]");
  await expect(groups).toHaveCount(PANTO.schedule.length);
  const schunk = PANTO.schedule.find((g: any) => g.g.startsWith("Pantograph (SCHUNK)"));
  const sg = page.locator(`#schedule [data-group="${schunk.g}"]`);
  await expect(sg.locator("li")).toHaveCount(schunk.items.length);
  await expect(sg.locator("h3 a")).toHaveAttribute("href", `${SCHED.u}#page=${schunk.p}`);

  // Trip schedule: only activities ticked for T, and the periodicity from the document
  const atT = PANTO.schedule.reduce((n: number, g: any) => n + g.items.filter((i: any) => i.s.includes("T")).length, 0);
  await page.locator('[data-sched="T"]').click();
  await expect(page.locator('[data-sched="T"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#schedule li")).toHaveCount(atT);
  await expect(page.locator("#schedule")).toContainText("Every 6 days or 10,000 km");
  for (const li of await page.locator("#schedule li").all()) await expect(li.locator("span", { hasText: /^T$/ })).toHaveCount(1);

  // Daily: only the daily safety examination group remains
  await page.locator('[data-sched="D"]').click();
  await expect(groups).toHaveCount(1);
  await expect(groups.first()).toContainText("Daily");
  await page.locator('[data-sched="all"]').click();
  await expect(groups).toHaveCount(PANTO.schedule.length);
});

test("faults open to the manual's own columns, and instructions link to their page", async ({ page }) => {
  await page.goto("/parts/VB-4.13");
  const tr = DATA.cards["VB-4.13"].faults[0];
  const first = page.locator("#faults details").first();
  await expect(first.locator("summary")).toContainText(tr.rows[0].f);
  await first.locator("summary").click();
  // the manual's own headings: "Immediate action" here, not "Possible cause"
  await expect(first.locator("b").nth(0)).toHaveText(tr.cols[1]);
  await expect(first.locator("b").nth(1)).toHaveText(tr.cols[2]);
  expect(tr.cols[1]).toBe("Immediate action");
  await expect(first.locator("li").first()).toHaveText(tr.rows[0].c[0].a[0]);   // steps as a list

  await page.goto("/parts/VB-1.7");
  const s = DATA.cards["VB-1.7"].safety[0];
  await expect(page.locator(`#safety [data-doc="${s.d}"] a`)).toHaveAttribute("href", `${DATA.docs[s.d].u}#page=${s.p}`);
});

test("card actions: 3D model at the part, assistant with the question typed in, related cases", async ({ page }) => {
  await page.goto("/parts/VB-1.7");
  await expect(page.getByRole("link", { name: "Show on 3D model" })).toHaveAttribute("href", "/viewer/coach.html?coach=TC&part=VB-1.7");
  await expect(page.getByRole("link", { name: "Related cases" })).toHaveAttribute("href", "/cases?part=VB-1.7");
  const href = await page.getByRole("link", { name: "Ask about this part" }).getAttribute("href");
  await page.goto(href!);
  await expect(page.locator("textarea").first()).toHaveValue(/Vande Bharat Vacuum circuit breaker \(VB-1\.7\): common defects/);
});

test("an unknown part is a 404", async ({ page }) => {
  const r = await page.goto("/parts/VB-9.99");
  expect(r!.status()).toBe(404);
});

test("the 3D viewer offers the card for parts that have one", async ({ page }) => {
  await page.goto("/viewer/coach.html?coach=TC&part=VB-1.6");
  await page.waitForFunction(() => (window as any).__vbRefs?.data, null, { timeout: 60_000 });
  const card = page.locator("#tab-inspect .vbrefs-bar a", { hasText: "Component card" });
  await expect(card).toHaveAttribute("href", "/parts/VB-1.6");
  await expect(card).toHaveAttribute("target", "_top");
  // a part without a card gets no such link
  const bare = PARTS.find((p) => p.coach_types.includes("TC") && !INDEX[p.part_id])!.part_id;
  await page.evaluate((code) => (window as any).__coach.select(COMPONENTS.find((c) => c.code === code)!.id), bare);
  await expect(page.locator("#tab-inspect .tag").first()).toHaveText(bare);
  await expect(page.locator("#tab-inspect .vbrefs-bar a", { hasText: "Component card" })).toHaveCount(0);
});

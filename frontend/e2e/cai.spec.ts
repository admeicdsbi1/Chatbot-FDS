import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// The committed data, so the tests follow it when a CAI is added.
type Item = { id: string; no: string; doc: string; title: string; crux: string; cat: string | null; coaches: string[];
  steps: { t: string; p: number; fig?: number }[]; figs: { src: string; cap: string }[]; view: { part: string; coach: string } };
const DATA: { items: Item[]; docs: Record<string, { u: string }> } =
  JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "cai.json"), "utf8"));
const by = (id: string) => DATA.items.find((x) => x.id === id)!;
const NOSE = by("a-2025-03");

declare const COMPONENTS: { id: string; code: string }[];

/** Waits for the embedded viewer to show a part; gives the coach and the names drawn on the picture. */
async function viewerShows(page: Page, code: string) {
  const frame = page.frame({ url: /coach\.html/ })!;
  await frame.waitForFunction((c) => {
    const V = (window as any).__coach, sel = V?.state.sel && COMPONENTS.find((x) => x.id === V.state.sel);
    return sel && sel.code === c && V.state.callouts;
  }, code, { timeout: 60_000 });
  return frame.evaluate(() => {
    const V = (window as any).__coach;
    return { type: V.state.type, names: V.state.callouts().map((x: { label: string }) => x.label) };
  });
}

test("a CAI opens with its main point, its steps with page links and pictures, and its place on the coach", async ({ page }) => {
  await page.goto("/cai");
  await expect(page.locator("[data-cai]")).toHaveCount(DATA.items.length);
  await expect(page.locator(`[data-detail="${DATA.items[0].id}"]`)).toBeVisible();   // a wide screen starts on the newest

  await page.locator(`[data-cai="${NOSE.id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`#${NOSE.id}$`));
  const d = page.locator(`[data-detail="${NOSE.id}"]`);
  await expect(d.locator("[data-crux]")).toContainText(NOSE.crux);
  await expect(d.locator("[data-cat]")).toHaveAttribute("data-cat", "A");
  await expect(d.locator("[data-step]")).toHaveCount(NOSE.steps.length);
  const pdf = DATA.docs[NOSE.doc].u;
  await expect(d.locator("[data-open-cai]")).toHaveAttribute("href", pdf);
  await expect(d.locator("[data-steps] ol li").nth(1).getByRole("link")).toHaveAttribute("href", `${pdf}#page=${NOSE.steps[1].p}`);

  // the picture follows the step, by click and by Next
  const pic = d.locator("[data-step-picture] img");
  await d.locator('[data-step="2"]').click();
  await expect(pic).toHaveAttribute("src", NOSE.figs[NOSE.steps[1].fig!].src);
  await d.getByRole("button", { name: "Next" }).click();
  await expect(d.locator('[data-step="3"]')).toHaveAttribute("aria-current", "step");
  await expect(pic).toHaveAttribute("src", NOSE.figs[NOSE.steps[2].fig!].src);
  await expect.poll(() => pic.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth), { timeout: 30_000 }).toBeGreaterThan(200);
  await d.locator("[data-step-picture] figure button").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const v = await viewerShows(page, NOSE.view.part);
  expect(v.type).toBe(NOSE.view.coach);
  expect(v.names).toHaveLength(1);   // only the part the CAI is about
});

test("search and filters narrow the list; a link opens its CAI; related CAIs lead on", async ({ page }) => {
  await page.goto("/cai#b-2025-17");
  const d = page.locator("[data-detail]");
  await expect(d).toHaveAttribute("data-detail", "b-2025-17");
  await expect(d.locator("[data-variants] li")).toHaveCount(6);
  await d.locator('[data-related="b-2025-16"]').click();
  await expect(d).toHaveAttribute("data-detail", "b-2025-16");

  const list = page.locator("[data-cai]");
  await page.getByRole("button", { name: "A · Immediately" }).click();
  await expect(list).toHaveCount(DATA.items.filter((x) => x.cat === "A").length);
  await page.getByRole("group", { name: "Coach" }).getByRole("button", { name: "TC", exact: true }).click();
  await expect(list).toHaveCount(DATA.items.filter((x) => x.cat === "A" && x.coaches.includes("TC")).length);
  await page.getByRole("group", { name: "Coach" }).getByRole("button", { name: "All" }).click();
  await page.getByRole("group", { name: "Category" }).getByRole("button", { name: "All" }).click();
  await page.getByRole("searchbox").fill("nose cone");
  await expect(page.locator(`[data-cai="${NOSE.id}"]`)).toBeVisible();
  expect(await list.count()).toBeLessThan(6);
  await page.getByRole("searchbox").fill("zzz");
  await expect(page.getByText("No CAI matches.")).toBeVisible();
});

test("every picture is served", async ({ request }) => {
  for (const f of DATA.items.flatMap((x) => x.figs)) {
    const r = await request.get(f.src);
    expect(r.status(), f.src).toBe(200);
    expect(r.headers()["content-type"], f.src).toContain("image/webp");
  }
});

test("print puts every step's picture on the sheet", async ({ page }) => {
  await page.addInitScript(() => { window.print = () => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>("img[data-sheet]")];
    (window as any).printed = { n: imgs.length, loaded: imgs.every((i) => i.complete && i.naturalWidth > 0) };
  }; });
  await page.goto(`/cai#${NOSE.id}`);
  await page.getByRole("button", { name: "Print / PDF" }).click();
  await expect.poll(() => page.evaluate(() => (window as any).printed), { timeout: 30_000 }).toEqual({ n: NOSE.steps.filter((s) => s.fig != null).length, loaded: true });
});

test("a component card lists the CAIs on its part", async ({ page }) => {
  await page.goto("/parts/VB-1.7");
  await page.locator('[data-cai-link="b-2025-07"]').click();
  await expect(page.locator("[data-detail]")).toHaveAttribute("data-detail", "b-2025-07");
});

test("phone: the list first, then the CAI in its place with the way back; pictures under the step", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto("/cai");
  await expect(page.locator("[data-cai-list]")).toBeVisible();
  await expect(page.locator("[data-detail]:visible")).toHaveCount(0);
  await page.locator(`[data-cai="${NOSE.id}"]`).tap();
  await expect(page.locator("[data-crux]")).toBeVisible();
  await expect(page.locator("[data-cai-list]")).toBeHidden();
  await page.locator('[data-step="2"]').tap();
  await expect(page.locator("[data-steps] ol img:visible")).toHaveAttribute("src", NOSE.figs[NOSE.steps[1].fig!].src);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator("[data-back]").tap();
  await expect(page.locator("[data-cai-list]")).toBeVisible();
  await ctx.close();
});

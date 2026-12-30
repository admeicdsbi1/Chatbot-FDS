import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { alike, causesOf, practiceSet, usable } from "../lib/nidaan/simulator";
import type { Troubleshoot } from "../lib/nidaan/troubleshoot";

// The committed explorer data: the practice is built from it, so the tests follow the library.
const DATA: Troubleshoot = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "troubleshoot.json"), "utf8"));
const join = (s: string[]) => s.join(" ");
const q = (t: string) => JSON.stringify(t);   // an attribute value, quoted for a CSS selector

declare const COMPONENTS: { id: string; code: string }[];
/** Waits until the embedded viewer has the part selected (it shows its own default first). */
async function viewerSelects(page: Page, code: string) {
  await expect.poll(() => page.frame({ url: /coach\.html/ }), { timeout: 30_000 }).toBeTruthy();
  await page.frame({ url: /coach\.html/ })!.waitForFunction((c) => {
    const sel = (window as any).__coach?.state.sel;
    return sel && COMPONENTS.find((x) => x.id === sel)?.code === c;
  }, code, { timeout: 60_000 });
}

test("every option is the manual's own text, and no wrong option repeats a right one", () => {
  const allCauses = new Set(DATA.groups.flatMap((g) => g.rows.flatMap((r) => r.c.map((e) => join(e.a)))));
  // a cause given on several rows (one per correction) is one cause, its correction all of them
  const allFixes = new Set(DATA.groups.flatMap((g) => g.rows.flatMap((r) => [...r.c, ...causesOf(r.c)].map((e) => join(e.b)))));
  let n = 0;
  for (let seed = 1; seed <= 10; seed++) {
    for (const s of practiceSet(DATA, seed, 200)) {
      const f = s.g.rows[s.i];
      const right = [...new Set(f.c.map((e) => join(e.a)))];
      expect(s.causes.filter((o) => o.right).map((o) => o.text).sort()).toEqual([...right].sort());
      for (const o of s.causes) {
        expect(allCauses.has(o.text)).toBe(true);
        if (!o.right) expect(right.some((r) => alike(r, o.text)), `${s.g.id}: ${o.text}`).toBe(false);
      }
      expect(right).toContain(join(s.found.a));
      const fix = s.actions.filter((o) => o.right);
      expect(fix.map((o) => o.text)).toEqual([f.c.filter((e) => join(e.a) === join(s.found.a)).map((e) => join(e.b)).join(" ")]);
      for (const o of s.actions) {
        expect(allFixes.has(o.text)).toBe(true);
        if (!o.right) expect(alike(join(s.found.b), o.text), `${s.g.id}: ${o.text}`).toBe(false);
      }
      expect(new Set(s.causes.map((o) => o.text)).size).toBe(s.causes.length);   // no option twice
      expect(new Set(s.actions.map((o) => o.text)).size).toBe(s.actions.length);
      expect(s.causes.length).toBeGreaterThan(right.length);   // there is something to rule out
      expect(s.actions.length).toBeGreaterThan(1);
      n++;
    }
  }
  // a whole-library set covers every usable fault once
  const faults = usable(DATA).reduce((k, t) => k + t.rows.length, 0);
  expect(new Set(practiceSet(DATA, 3, 999).map((s) => `${s.g.id}/${s.i}`)).size).toBe(faults);
  expect(n).toBe(10 * faults);
});

test("a cause the manual gives for two pantograph faults is never offered as wrong for either", () => {
  const g = DATA.groups.find((x) => x.id === "pantograph-schunk")!;
  const shared = "Static contact force is poorly adjusted.";
  const with_ = g.rows.map((r, i) => i).filter((i) => g.rows[i].c.some((e) => join(e.a) === shared));
  expect(with_.length).toBeGreaterThanOrEqual(2);
  for (let seed = 1; seed <= 200; seed++) {
    for (const s of practiceSet(DATA, seed, 99, g.id)) {
      if (with_.includes(s.i)) expect(s.causes.filter((o) => !o.right).map((o) => o.text)).not.toContain(shared);
    }
  }
});

test("the coach turns to the fault's equipment", async ({ page }) => {
  const s = practiceSet(DATA, 5, 10)[0];
  await page.goto("/simulator?set=5");
  await expect(page.locator(`[data-scenario="${s.g.id}/${s.i + 1}"]`)).toBeVisible({ timeout: 30_000 });
  await viewerSelects(page, s.g.part!);
});

// The walk below runs without the 3D coach: in headless Chrome it renders with software WebGL
// (measured 5 animation frames in 2 s), which starves the page and times out ordinary clicks.
test("a shared set number gives the same faults, and right answers score full marks", async ({ page }) => {
  await page.route("**/viewer/coach.html*", (r) => r.abort());
  const eq = "pantograph-schunk";
  const set = practiceSet(DATA, 7, 10, eq);
  await page.goto(`/simulator?set=7&eq=${eq}`);
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });   // the dev server's corner button covers low buttons
  await expect(page.locator("[data-set]")).toHaveText(/Set 7/, { timeout: 30_000 });
  for (const [k, s] of set.entries()) {
    await expect(page.locator(`[data-scenario="${s.g.id}/${s.i + 1}"]`)).toBeVisible();
    for (const o of s.causes.filter((x) => x.right)) await page.locator(`[data-cause-option=${q(o.text)}] input`).check();
    await page.getByRole("button", { name: "Check" }).click();
    await expect(page.locator("[data-q1]")).toHaveAttribute("data-q1", "right");
    await page.locator(`[data-action-option=${q(s.actions.find((o) => o.right)!.text)}]`).click();
    for (const step of s.found.b) await expect(page.locator("[data-answer]")).toContainText(step);
    await page.getByRole("button", { name: k + 1 === set.length ? "See the score" : "Next fault" }).click();
  }
  await expect(page.locator("[data-score]")).toHaveAttribute("data-score", String(set.length * 2));
});

test("a wrong pick is marked as not listed for this fault", async ({ page }) => {
  await page.route("**/viewer/coach.html*", (r) => r.abort());
  const set = practiceSet(DATA, 11, 10);
  const s = set[0];
  await page.goto("/simulator?set=11");
  await expect(page.locator(`[data-scenario="${s.g.id}/${s.i + 1}"]`)).toBeVisible({ timeout: 30_000 });
  const wrong = s.causes.find((o) => !o.right)!;
  await page.locator(`[data-cause-option=${q(wrong.text)}] input`).check();
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.locator("[data-q1]")).toHaveAttribute("data-q1", "wrong");
  await expect(page.locator(`[data-cause-option=${q(wrong.text)}]`)).toContainText("Not listed for this fault");
  await expect(page.locator(`[data-cause-option=${q(s.causes.find((o) => o.right)!.text)}]`)).toContainText("Listed, not picked");
});

test("the explorer links an equipment's faults to its practice set", async ({ page }) => {
  await page.goto("/troubleshoot#pantograph-schunk/1");
  await page.locator("[data-practise=pantograph-schunk]").click();
  await expect(page).toHaveURL(/\/simulator\?.*eq=pantograph-schunk/, { timeout: 30_000 });   // the dev server may have to build the page first
  await expect(page.locator("select")).toHaveValue("pantograph-schunk", { timeout: 30_000 });
});

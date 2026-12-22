import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// Globals of the viewer page, referenced inside page.evaluate callbacks.
declare const COMPONENTS: { id: string; code: string }[];

// The committed map the viewer loads, so the tests follow it when the library changes.
const REFS = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "public", "viewer", "part-refs.json"), "utf8"));
const PARTS: { part_id: string; coach_types: string[] }[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "..", "backend", "data", "parts.json"), "utf8"));

async function open(page: Page, query = "") {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/viewer/coach.html" + query);
  await page.waitForFunction(() => (window as any).__vbRefs?.data, null, { timeout: 60_000 });
  return errors;
}

test("an inspected part lists its library references, troubleshooting first, each at its page", async ({ page }) => {
  const errors = await open(page, "?coach=TC&part=VB-1.6");
  const refs = REFS.parts["VB-1.6"];
  const pane = page.locator("#tab-inspect");
  await expect(pane.locator(".ttl")).toContainText("Pantograph");
  await expect(pane.locator(".vbrefs-bar .vb-ghost")).toHaveText(`${refs.length} library references`);
  await expect(pane.locator(".vbref")).toHaveCount(refs.length);
  await expect(pane.locator(".vbrefs-k").first()).toHaveText("Troubleshooting");
  const first = refs[0], doc = REFS.docs[first.d];
  await expect(pane.locator(".vbref").first()).toHaveAttribute("href", `${doc.u}#page=${first.p}`);
  await expect(pane.locator(".vbref").first()).toHaveAttribute("target", "_blank");
  await expect(pane.locator(".vbref b").first()).toContainText(doc.t);
  await expect(pane.locator(".vbrefs-n")).toContainText(`${REFS.counts["VB-1.6"].passages} passages`);
  const withMore = refs.findIndex((r: any) => r.more.length);
  const more = pane.locator(".vbref-w").nth(withMore).locator(".vbmore");
  await expect(more).toHaveText(`also ${refs[withMore].more.map((p: number) => `p. ${p}`).join(", ")}`);
  await expect(more.locator("a").first()).toHaveAttribute("href", `${REFS.docs[refs[withMore].d].u}#page=${refs[withMore].more[0]}`);
  expect(errors).toEqual([]);
});

test("the panel follows the selection, and says so when nothing in the library names a part", async ({ page }) => {
  await open(page, "?coach=MC&part=VB-5.8");
  const pane = page.locator("#tab-inspect");
  await expect(pane.locator(".vbref")).toHaveCount(REFS.parts["VB-5.8"].length);
  const bare = PARTS.find((p) => p.coach_types.includes("MC") && !REFS.parts[p.part_id])!.part_id;
  await page.evaluate((code) => (window as any).__coach.select(COMPONENTS.find((c) => c.code === code)!.id), bare);
  await expect(pane.locator(".tag").first()).toHaveText(bare);
  await expect(pane.locator(".vbrefs")).toContainText("No library passage names this part yet.");
  await expect(pane.locator(".vbrefs-bar .vb-ghost")).toHaveCount(0);
  await expect(pane.locator(".vbrefs-bar")).toHaveCount(1);   // one bar, not one per selection
});

test("ask about this part opens the assistant with the question typed in, not sent", async ({ page }) => {
  await open(page, "?coach=TC&part=VB-1.7");
  const ask = page.locator("#tab-inspect .vbrefs-bar a", { hasText: "Ask about this part" });
  const href = await ask.getAttribute("href");
  expect(href).toMatch(/^\/ask\?ask=/);   // the chat, at /ask since 2026-12-22
  expect(decodeURIComponent(href!.slice(9))).toContain("Vande Bharat Vacuum Circuit Breaker (VB-1.7)");
  await expect(page.locator("#tab-inspect .vbrefs-bar a", { hasText: "Related cases" })).toHaveAttribute("href", "/cases?part=VB-1.7");
  await page.goto(href!);
  await expect(page.locator("textarea").first()).toHaveValue(/Vacuum Circuit Breaker \(VB-1\.7\): common defects/);
});

test("the GA drawing stops the running train, and Run is disabled while it builds", async ({ page }) => {
  await open(page);
  await page.evaluate(() => document.getElementById("btnRun")!.click());
  expect(await page.evaluate(() => (document.getElementById("btnRun") as HTMLButtonElement).disabled)).toBe(true);
  await page.waitForFunction(() => document.body.classList.contains("running"), null, { timeout: 60_000 });
  expect(await page.evaluate(() => (document.getElementById("btnRun") as HTMLButtonElement).disabled)).toBe(false);
  await page.evaluate(() => document.getElementById("btnGA")!.click());
  await expect(page.locator("body")).not.toHaveClass(/running/);
  await expect(page.locator("#spd")).toBeHidden();
  await expect(page.locator("#ga")).toHaveClass(/on/);
});

import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// The committed explorer data, so the tests follow it when the library changes.
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "troubleshoot.json"), "utf8"));
const G = Object.fromEntries(DATA.groups.map((g: any) => [g.id, g]));
const MANUAL = DATA.docs[DATA.trouble_doc];
const SMI = DATA.docs[DATA.enroute.d];

// Globals of the viewer page, referenced inside frame.evaluate callbacks.
declare const COMPONENTS: { id: string; code: string }[];

/** What the embedded viewer shows: coach, camera preset, selected part, tinted parts. */
async function viewerShows(page: Page, code: string) {
  const frame = page.frame({ url: /coach\.html/ })!;
  await frame.waitForFunction((c) => {
    const V = (window as any).__coach;
    const sel = V?.state.sel && COMPONENTS.find((x) => x.id === V.state.sel);
    return sel && sel.code === c;
  }, code, { timeout: 60_000 });
  return frame.evaluate(() => {
    const V = (window as any).__coach, B = (window as any).__vb;
    const codeOf: Record<string, string> = {};
    COMPONENTS.forEach((c) => (codeOf[c.id] = c.code));
    const tints = new Set<string>();
    B.tint.forEach((tone: string, mesh: any) => tints.add(`${codeOf[mesh.userData.comp]}:${tone}`));
    return { type: V.state.type, preset: V.state.preset, tints: [...tints] };
  });
}

test("picking a fault lists each cause under the manual's headings and turns the coach to the part", async ({ page }) => {
  await page.goto("/troubleshoot");
  await expect(page.locator("[data-detail=none]")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-group]")).toHaveCount(DATA.groups.length);

  const panto = G["pantograph-schunk"];
  await page.locator('[data-group="pantograph-schunk"] > button').click();
  await page.locator('[data-fault="pantograph-schunk/1"]').click();
  await expect(page).toHaveURL(/#pantograph-schunk\/1$/);
  const d = page.locator('[data-detail="pantograph-schunk/1"]');
  await expect(d.locator("h2")).toContainText(panto.rows[0].f);
  await expect(d.locator("[data-cause]")).toHaveCount(panto.rows[0].c.length);
  const c0 = d.locator("[data-cause]").first();
  await expect(c0.locator("b")).toHaveText([panto.cols[1], panto.cols[2]]);
  await expect(c0.getByRole("link", { name: `p. ${panto.rows[0].c[0].p}` })).toHaveAttribute("href", `${MANUAL.u}#page=${panto.rows[0].c[0].p}`);
  await expect(d.locator("[data-place]")).toHaveAttribute("data-place", "VB-1.6");
  await expect(d.locator('[data-card-link="VB-1.6"]')).toHaveAttribute("href", "/parts/VB-1.6");

  const v = await viewerShows(page, "VB-1.6");
  expect(v.type).toBe("TC");
  expect(v.preset).toBe("roof");
  expect(v.tints).toEqual(["VB-1.6:fault"]);

  // a fault on another coach moves the viewer there
  await page.locator('[data-group="traction-motor-tsa"] > button').click();
  await page.locator('[data-fault="traction-motor-tsa/2"]').click();
  const m = await viewerShows(page, "VB-5.3");
  expect(m.type).toBe("MC");
  expect(m.preset).toBe("bogie");
});

test("search finds a fault by its error code or by a word in its causes", async ({ page }) => {
  await page.goto("/troubleshoot");
  const box = page.getByRole("searchbox");
  await box.fill("CODE - 44");
  await expect(page.locator("[data-group]")).toHaveCount(1);
  await expect(page.locator("[data-fault]")).toHaveCount(1);
  await expect(page.locator("[data-fault]")).toHaveAttribute("data-fault", /^plug-doors-ife-error-codes\//);

  await box.fill("priming");   // only in a cause of the pump, not in any fault's name
  await expect(page.locator("[data-group]")).toHaveCount(1);
  await expect(page.locator("[data-fault]")).toHaveText(["Pump does not lift water"]);

  await box.fill("zzqx");
  await expect(page.getByText("No fault matches “zzqx”.")).toBeVisible();
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.locator("[data-group]")).toHaveCount(DATA.groups.length);
});

test("a shared link opens its fault; four-column tables show their tests and checks", async ({ page }) => {
  const w = G["windscreen-wiper-hepworth-rail"];
  await page.goto("/troubleshoot#windscreen-wiper-hepworth-rail/1");
  const d = page.locator('[data-detail="windscreen-wiper-hepworth-rail/1"]');
  await expect(d.locator("h2")).toContainText(w.rows[0].f, { timeout: 30_000 });
  await expect(d.locator("[data-cause]").first().locator("b")).toHaveText([w.cols[1], w.cols[2], w.cols[3]]);
  expect(w.cols[2]).toBe("Tests and checks");
  await expect(page.locator('[data-fault="windscreen-wiper-hepworth-rail/1"]')).toHaveAttribute("aria-current", "true");

  // a section the map has not placed says so instead of pointing at a wrong part
  await page.goto("/troubleshoot#pail-light-ensave/1");
  await expect(page.locator('[data-detail="pail-light-ensave/1"]')).toContainText("Not placed on the 3D model yet.");
  // the nearest-part placement is labelled
  await page.goto("/troubleshoot#monoblock-water-pump-cec/1");
  await expect(page.locator('[data-detail="monoblock-water-pump-cec/1"] [data-place]')).toContainText("nearest part on the model");
});

test("a driver display fault with no scene opens its isolation procedure at the page", async ({ page }) => {
  await page.goto("/troubleshoot");
  const id = "f1-coupler-disconnected-while-running";
  const f1 = DATA.enroute.items.find((e: any) => e.id === id);
  expect(f1.ddu).toBeUndefined();
  await page.locator(`[data-proc="${id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`#driver/${id}$`));
  const d = page.locator(`[data-detail="driver/${id}"]`);
  await expect(d.getByRole("link", { name: /Open the isolation procedure/ })).toHaveAttribute("href", `${SMI.u}#page=${f1.p}`);
  await expect(d.locator("[data-place]")).toHaveAttribute("data-place", "VB-2.31");
  const v = await viewerShows(page, "VB-2.31");
  expect(v.tints).toContain("VB-2.31:fault");
});

test("cards and the 3D viewer link into the explorer", async ({ page }) => {
  await page.goto("/parts/VB-4.13");
  await page.locator("[data-trouble-link]").click();
  await expect(page).toHaveURL(/\/troubleshoot#main-transformer$/);
  await expect(page.locator('[data-group="main-transformer"] > button')).toHaveAttribute("aria-expanded", "true", { timeout: 30_000 });

  await page.goto("/viewer/coach.html?coach=TC&part=VB-1.6");
  const t = page.locator("#tab-inspect .vbrefs-bar a", { hasText: "Troubleshoot" });
  await expect(t).toHaveAttribute("href", "/troubleshoot#pantograph-schunk", { timeout: 60_000 });
  await expect(t).toHaveAttribute("target", "_top");
});

test("the header links to the explorer", async ({ page }) => {
  await page.goto("/parts");
  await page.getByRole("link", { name: "Troubleshoot", exact: true }).first().click();
  await expect(page).toHaveURL(/\/troubleshoot$/);
  await expect(page.locator("h1")).toHaveText("Troubleshooting");
});

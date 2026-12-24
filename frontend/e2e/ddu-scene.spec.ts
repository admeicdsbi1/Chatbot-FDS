import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { stepPos, stepView, type Troubleshoot } from "../lib/nidaan/troubleshoot";
import { BU_NAMES, buOf, CARS, FORMATIONS, trailerOf } from "../lib/nidaan/rake";

// The driver-display scenes (ingest/ddu_scenes.json, checked against the SMI by build_troubleshoot.py)
// played beside the 3D coach on /troubleshoot.
const root = path.join(__dirname, "..");
const DATA: Troubleshoot = JSON.parse(fs.readFileSync(path.join(root, "data", "troubleshoot.json"), "utf8"));
const SRC = JSON.parse(fs.readFileSync(path.join(root, "..", "ingest", "ddu_scenes.json"), "utf8")).scenes;
const scenes = DATA.enroute.items.filter((e) => e.ddu);
const scene = (id: string) => scenes.find((e) => e.id === id)!.ddu!;
const q = (t: string) => JSON.stringify(t);

/** Logic tests do not need the 3D coach: under software WebGL it starves the page of frames. */
async function openScene(page: Page, id: string) {
  await page.route("**/viewer/coach.html*", (r) => r.abort());
  await page.goto(`/troubleshoot#driver/${id}`);
  await page.addStyleTag({ content: "nextjs-portal{display:none}" });
  await expect(page.locator(`[data-scene=${q(id)}]`)).toBeVisible();
}

test("the scene's rakes are the viewer's rakes", () => {
  const js = fs.readFileSync(path.join(root, "public", "viewer", "coach", "data2.js"), "utf8");
  const block = (name: string) => {
    const m = js.match(new RegExp(`const ${name} = (\\{[^}]*\\});`));
    expect(m, name).toBeTruthy();
    return JSON.parse(m![1].replace(/'/g, '"').replace(/(\d+):/g, '"$1":'));
  };
  expect(block("FORMATIONS")).toEqual(FORMATIONS);
  expect(block("BU_NAMES")).toEqual(BU_NAMES);
  for (const cars of CARS) {
    const rake = FORMATIONS[cars];
    expect(rake.length).toBe(cars);
    expect(BU_NAMES[cars].length).toBe(cars / 4);
    // every basic unit of four has one trailer with the compressor, its DTC or NDTC, and one pantograph coach
    for (let pos = 1; pos <= cars; pos++) {
      const t = trailerOf(pos, cars);
      expect(buOf(t)).toBe(buOf(pos));
      expect(["DTC", "NDTC"]).toContain(rake[t - 1]);
    }
    for (let k = 0; k < cars / 4; k++) expect(rake.slice(4 * k, 4 * k + 4).filter((x) => x === "TC")).toHaveLength(1);
  }
  expect(trailerOf(6, 8)).toBe(8);
  // ICF formation revised 12/2021: the middle units meet at their NDTCs
  expect([FORMATIONS[16][7], FORMATIONS[16][8]]).toEqual(["NDTC", "NDTC"]);
});

test("the pilot scenes are in the data, each step the SMI's text and page", () => {
  expect(scenes.map((e) => e.id).sort()).toEqual(Object.keys(SRC).sort());
  for (const e of scenes) {
    const src = SRC[e.id];
    expect(e.ddu!.steps.map((s) => [s.t, s.p])).toEqual(src.steps.map((s: { t: string; p: number }) => [s.t, s.p]));
    expect(e.ddu!.faults).toEqual(src.faults);
    for (const s of e.ddu!.steps) {
      if (s.key) expect(e.ddu!.softkeys).toContain(s.key);
      if (s.part) expect(s.pn, `${e.id}: ${s.t}`).toBeTruthy();   // the build named the part
      else expect(s.where, `${e.id}: a step with no part says why`).toBeTruthy();
    }
  }
});

test("each step's view goes to the right coach: cab steps to C1, unit steps to the unit's trailer", () => {
  const pb = scene("parking-brake-stuck"), mr = scene("mr-pressure-low");
  const cab = pb.steps.find((s) => s.at === "cab")!, fault = pb.steps.find((s) => s.at === "fault" && s.part)!;
  expect(stepView(cab, 9)).toMatchObject({ type: "vb:view", coach_position: "C1", focus_part: cab.part, zoom: true, pulse: false });
  expect(stepView(fault, 9)).toMatchObject({ coach_position: "C9", focus_part: fault.part, zoom: true, pulse: true,
    highlight: [{ part_id: fault.part, tone: "fault" }] });
  expect(stepView(fault, 9)).not.toHaveProperty("isolate_layers");   // a red part shows through the body
  expect(stepView(cab, 9)).toMatchObject({ isolate_layers: [cab.layer] });   // a blue one does not
  const unit = mr.steps.find((s) => s.at === "bu")!;
  expect(stepPos(unit, 7)).toBe(8);   // C7 is in BU2, whose compressor coach is the C8 NDTC
  expect(stepPos(unit, 14)).toBe(16);
  expect(stepPos(unit, 14, 20)).toBe(13);   // on 20 cars C14 is in the third middle unit, BU5
  expect(stepView(fault, 18, 20)).toMatchObject({ cars: 20, coach_position: "C18" });
  const none = { ...fault, part: undefined };   // a step whose place is not known: the coach only
  expect(stepView(none, 5)).toEqual({ type: "vb:view", cars: 16, coach_position: "C5", labels: "focus", camera: "assembled" });
});

for (const { id } of scenes) test(`${id}: the alarm, then each step lit on the DDU with its softkey`, async ({ page }) => {
  const s = scene(id);
  await openScene(page, id);
  const alarm = page.locator("[data-ddu-alarm]");
  for (const f of s.faults) await expect(alarm).toContainText(f);
  await expect(page.locator("[data-ddu-legend]")).toHaveText(s.legend);
  await expect(page.locator("[data-step]")).toHaveAttribute("data-step", "-1");
  await expect(page.locator("[data-marked]")).toHaveAttribute("data-marked", String(s.start ?? 5));

  for (let k = 0; k < s.steps.length; k++) {
    await page.locator("[data-next]").click();
    const st = s.steps[k];
    await expect(page.locator("[data-step]")).toHaveAttribute("data-step", String(k));
    await expect(page.locator("[data-step]")).toContainText(st.t);
    await expect(page.locator("[data-ddu-help] [aria-current=step]")).toHaveText(`${k + 1}. ${st.t}`);
    const lit = page.locator("[data-softkey][data-on]");
    if (st.key) await expect(lit).toHaveAttribute("data-softkey", st.key);
    else await expect(lit).toHaveCount(0);
    await expect(page.locator("[data-step-place]")).toHaveAttribute("data-step-place", st.part || "none");
    if (k === s.steps.length - 1) await expect(page.locator("[data-next]")).toHaveCount(0);
  }
});

test("a procedure that names its coach opens on it, and a scene with no stated effect shows none", async ({ page }) => {
  const eol = scene("emergency-off-loop-triggered");
  expect(eol.effect).toBeUndefined();
  await openScene(page, "emergency-off-loop-triggered");
  await expect(page.locator("[data-marked]")).toContainText("C3 TC");   // "check the MCBs of EOL loop in TC coach"
  await expect(page.locator("[data-step]")).not.toContainText("undefined");
  await page.locator("[data-next]").click();
  await expect(page.locator("[data-step-place]")).toContainText("C3 TC");
});

test("marking a coach on the rake moves the fault steps there, and a basic unit to its trailer", async ({ page }) => {
  await openScene(page, "parking-brake-stuck");
  await page.locator('[data-coach="9"]').click();
  await expect(page.locator("[data-marked]")).toHaveAttribute("data-marked", "9");
  await page.locator("[data-next]").click();   // step 1: in the cab
  await expect(page.locator("[data-step-place]")).toContainText("C1 DTC");
  await page.locator("[data-next]").click();   // step 2: the calipers of the marked coach
  await expect(page.locator("[data-step-place]")).toContainText("E2 NDTC");

  await page.goto("/troubleshoot#driver/mr-pressure-low");
  await expect(page.locator('[data-scene="mr-pressure-low"]')).toBeVisible();
  await page.locator('[data-coach="14"]').click();
  await expect(page.locator("[data-marked]")).toContainText("BU6");   // as the driver display numbers it
  await page.locator("[data-next]").click();
  await expect(page.locator("[data-step-place]")).toContainText("C14 DTC");
});

test("a 20-coach rake: five basic units, the fault moves to its coaches", async ({ page }) => {
  await openScene(page, "mr-pressure-low");
  await expect(page.locator("[data-coach]")).toHaveCount(16);
  await page.locator('[data-cars="20"]').click();
  await expect(page.locator("[data-coach]")).toHaveCount(20);
  await page.locator('[data-coach="14"]').click();
  await expect(page.locator("[data-marked]")).toContainText("BU5 · compressor coach C11");
  await page.locator('[data-coach="19"]').click();
  await expect(page.locator("[data-marked]")).toContainText("BU6 · compressor coach C18");
  await page.locator('[data-cars="16"]').click();   // the 19th coach is not on a 16-coach rake: back to the scene's start
  await expect(page.locator("[data-coach]")).toHaveCount(16);
  await expect(page.locator("[data-marked]")).toHaveAttribute("data-marked", String(scene("mr-pressure-low").start ?? 5));
});

test("Present fills the screen and Esc leaves it; the SMI's own screen can be shown", async ({ page }) => {
  await openScene(page, "ep-brake-stuck");
  await page.locator("[data-present]").click();
  await expect(page.locator('[data-stage="present"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-stage="present"]')).toHaveCount(0);

  await page.locator("[data-original-toggle]").click();
  const img = page.locator("[data-original]");
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(500);
});

test("the coach flies in to one bogie's calipers on the marked coach", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/troubleshoot#driver/parking-brake-stuck");
  await page.addStyleTag({ content: "nextjs-portal{display:none}" });
  await page.locator('[data-coach="9"]').click();
  await page.locator("[data-next]").click();
  await page.locator("[data-next]").click();   // step 2: check the parking brakes are released
  await expect.poll(() => page.frame({ url: /coach\.html/ }), { timeout: 30_000 }).toBeTruthy();
  const at = await page.frame({ url: /coach\.html/ })!.waitForFunction(() => {
    const V = (window as any).__coach;
    if (!V || V.state.sel !== "caliper" || V.state.pos !== 9 || V.cam.tDist > 12) return false;
    return { x: V.cam.tTgt.x, dist: V.cam.tDist, labels: V.state.labels };
  }, null, { timeout: 60_000 }).then((h) => h.jsonValue()) as { x: number; dist: number; labels: unknown };
  expect(Math.abs(Math.abs(at.x) - 7.45)).toBeLessThan(0.5);   // one bogie (at +-7.45), not both
  expect(at.labels).toBe("focus");
});

test("a brake-cock step shows the brake skid from the side its cocks are on", async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/troubleshoot#driver/parking-brake-stuck");   // openScene() keeps the 3D view out
  await page.addStyleTag({ content: "nextjs-portal{display:none}" });
  for (const coach of [3, 14]) {   // both are TCs, one in each half of the rake
    await page.locator(`[data-coach="${coach}"]`).click();
    for (let k = 0; k < 8 && !(await page.locator("[data-step]").innerText()).includes("Isolate respective coach parking brake"); k++) await page.locator("[data-next]").click();
    await expect(page.locator("[data-site]")).toContainText("red handle on the right of panel B01");
    await expect.poll(() => page.frame({ url: /coach\.html/ }), { timeout: 30_000 }).toBeTruthy();
    const cam = await page.frame({ url: /coach\.html/ })!.waitForFunction((pos) => {
      const V = (window as any).__coach;
      if (!V || V.state.sel !== "ep_panel" || V.state.pos !== pos || V.cam.tDist > 8) return false;
      return { z: V.cam.tTgt.z, side: Math.cos(V.cam.tYaw), pitch: V.cam.tPitch };
    }, coach, { timeout: 120_000 }).then((h) => h.jsonValue()) as { z: number; side: number; pitch: number };
    expect(Math.abs(cam.z)).toBeGreaterThan(0.6);   // one side of the coach, not its middle
    expect(Math.sign(cam.side)).toBe(Math.sign(cam.z));
    expect(cam.pitch).toBeLessThan(0.2);
  }
});

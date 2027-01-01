import { test, expect, type Frame, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { LABELS } from "../lib/nidaan/rake";

// Globals of the viewer page, referenced inside frame.evaluate callbacks.
declare const COMPONENTS: { id: string; code: string }[];

const SAMPLE = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "..", "backend", "test_fixtures", "case_sample.json"), "utf8")
);
const SHOTS = path.join(__dirname, "..", "e2e-shots");   // test-results/ is wiped on every run

// A same-origin parent page, as the case player will be. 760 px is narrower than the
// viewer's own 900 px phone gate, which used to measure the iframe instead of the device.
const HARNESS = `<!doctype html><body style="margin:0">
<iframe id="v" src="/viewer/coach.html?ui=min" style="width:760px;height:520px;border:0"></iframe>
<script>
  window.msgs = [];
  addEventListener('message', e => { if (e.origin === location.origin) msgs.push(e.data); });
  window.send = d => document.getElementById('v').contentWindow.postMessage(d, location.origin);
</script></body>`;

async function openHarness(page: Page): Promise<Frame> {
  await page.route("**/__harness.html", (r) => r.fulfill({ contentType: "text/html", body: HARNESS }));
  await page.goto("/__harness.html");
  await page.waitForFunction(() => (window as any).msgs.some((m: any) => m.type === "vb:ready"), null, { timeout: 60_000 });
  const frame = page.frame({ url: /coach\.html/ })!;
  expect(await page.evaluate(() => (window as any).msgs.find((m: any) => m.type === "vb:ready").no3d)).toBeFalsy();
  return frame;
}

// The viewer's state plus every tinted mesh as {code, tone, world x, world z}.
function probe(frame: Frame) {
  return frame.evaluate(() => {
    const V = (window as any).__coach, B = (window as any).__vb, S = V.state;
    const code: Record<string, string> = {};
    COMPONENTS.forEach((c) => (code[c.id] = c.code));
    const tints: { code: string; tone: string; x: number; z: number }[] = [];
    B.tint.forEach((tone: string, mesh: any) => {
      const p = mesh.getWorldPosition(new mesh.position.constructor());
      tints.push({ code: code[mesh.userData.comp], tone, x: +p.x.toFixed(2), z: +p.z.toFixed(2) });
    });
    return {
      type: S.type, pos: S.pos, preset: S.preset, mode: S.mode, explode: S.target,
      visible: [1, 2, 3, 4, 5, 6].filter((L) => S.vis[L]), sel: S.sel ? code[S.sel] : null, tints,
      camZ: V.camera.position.z,
    };
  });
}

async function settle(frame: Frame) {
  await frame.waitForFunction(() => {
    const V = (window as any).__coach;
    return Math.abs(V.cam.dist - V.cam.tDist) < 0.05 && Math.abs(V.state.explode - V.state.target) < 0.01;
  }, null, { timeout: 90_000 });   // about 12 drawn frames; software WebGL can take seconds for one
}

const context = { case_id: SAMPLE.case_id, parts: SAMPLE.parts };
const toneOf = (s: Awaited<ReturnType<typeof probe>>, code: string) => [...new Set(s.tints.filter((t) => t.code === code).map((t) => t.tone))];

test("the viewer opened with no parameters behaves as before (rebranded)", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  await page.goto("/viewer/coach.html");
  await page.waitForFunction(() => (window as any).__vb, null, { timeout: 60_000 });
  const frame = page.mainFrame();
  await settle(frame);
  const s = await probe(frame);
  expect(s).toMatchObject({ type: "DTC", pos: 1, preset: "iso", mode: "classic", sel: "VB-2.9", tints: [] });
  expect(s.visible).toEqual([1, 2, 3, 4, 5, 6]);
  await expect(page.locator("#top")).toContainText("NIDAAN");   // the Nidaan wordmark (2026-12-22)
  await expect(page.locator("#top")).not.toContainText(/IRIMEE|Student/);
  // every tab, Sources and Specs included, is free of upstream institution names
  await expect(page.locator("body")).not.toContainText(/IRIMEE|Gati Shakti|Jamalpur|HSRA/i);
  await expect(page.locator("#tab-src")).toContainText("Shakurbasti");
  await expect(page.locator("#dock")).toBeVisible();
  await expect(page.locator("#rake")).toBeVisible();
  await expect(page.locator("#vbcase")).toBeHidden();
  await page.screenshot({ path: path.join(SHOTS, "viewer-standalone.png") });
  expect(errors).toEqual([]);
});

test("steps through the sample case's views", async ({ page }) => {
  test.setTimeout(300_000);
  const frame = await openHarness(page);
  await expect(frame.locator("#nomob")).toHaveCount(0);   // 3D runs in a 760 px iframe
  await expect(frame.locator("#top")).toBeHidden();        // ui=min
  await expect(frame.locator("#dock")).toBeHidden();
  const gl = (await frame.locator("#gl").boundingBox())!;  // the 3D canvas fills the embed
  expect(gl.width).toBeGreaterThan(700);
  expect(gl.height).toBeGreaterThan(480);

  const expected = [
    { preset: "assembled", visible: [1, 2, 3, 4, 5, 6], sel: null },
    { preset: "bogie", visible: [5], sel: "VB-5.31" },
    { preset: "bogie", visible: [5], sel: "VB-5.8" },
  ];
  for (const [i, step] of SAMPLE.steps.entries()) {
    await page.evaluate((m) => (window as any).send(m), { type: "vb:view", ...step.view, context });
    await settle(frame);
    const s = await probe(frame);
    await page.screenshot({ path: path.join(SHOTS, `viewer-step-${step.id}.png`) });

    expect(s, step.id).toMatchObject({ type: "MC", pos: 4, mode: "classic", ...expected[i] });
    expect(s.visible, step.id).toEqual(expected[i].visible);
    if (step.view.explode != null) expect(s.explode).toBeCloseTo(step.view.explode / 100);
    for (const h of step.view.highlight) expect(toneOf(s, h.part_id), `${step.id} ${h.part_id}`).toEqual([h.tone]);

    // VB-5.8 is located at bogie 2, axle 3, left in the case: only that axle box (one mesh per material),
    // i.e. the +x axle of the -x bogie (world x ~ -7.45 + 1.35), on the -z side.
    const box = s.tints.filter((t) => t.code === "VB-5.8");
    expect(box.length, step.id).toBeGreaterThan(0);
    expect(s.camZ, `${step.id} camera looks from the L (-z) side`).toBeLessThan(0);
    for (const t of box) {
      expect(t.x).toBeGreaterThan(-6.3);
      expect(t.x).toBeLessThan(-5.9);
      expect(t.z).toBeLessThan(0);
    }
  }
  // the last step's ok wheelset is bogie 2 axle 3 (no side): the axle and both wheels only
  const wheels = (await probe(frame)).tints.filter((t) => t.code === "VB-5.5");
  expect(wheels.length).toBe(3);
  wheels.forEach((t) => expect(Math.abs(t.x + 6.1)).toBeLessThan(0.2));
});

test("a step names only its own parts, in their colours; without `labels` the full list is back", async ({ page }) => {
  const frame = await openHarness(page);
  const send = (m: object) => page.evaluate((x) => (window as any).send(x), { type: "vb:view", coach_type: "MC", camera: "bogie", ...m });
  const names = () => frame.evaluate(() => {
    const c = (window as any).__coach.state.callouts;
    return c ? c().map((x: any) => [x.label, x.tone]) : null;
  });
  const parts = { focus_part: "VB-5.8", highlight: [{ part_id: "VB-5.8", tone: "fault" }, { part_id: "VB-5.7", tone: "ok" }] };
  await send({ ...parts, labels: "step" });
  await settle(frame);
  const step = (await names())!;
  expect(step.map((x: string[]) => x[1])).toEqual(["#DC2626", "#16A34A"]);
  await send({ ...parts, labels: "focus" });
  await settle(frame);
  expect(await names()).toEqual([step[0]]);
  // a coach's own name for a part: the DTC's PRM toilet is the MC's ordinary one
  for (const [coach_type, name] of [["DTC", "PRM toilet"], ["MC", "Vacuum-assisted bio-toilet"]]) {
    await send({ coach_type, camera: "saloon", focus_part: "VB-3.10", labels: "step" });
    await settle(frame);
    expect((await names())!.map((x: string[]) => x[0])).toEqual([name]);
  }
  await send(parts);
  await settle(frame);
  expect(await names()).toBeNull();
});

test("clicking a part in a case posts vb:partSelected and shows it in the case", async ({ page }) => {
  const frame = await openHarness(page);
  const last = SAMPLE.steps[SAMPLE.steps.length - 1];
  await page.evaluate((m) => (window as any).send(m), { type: "vb:view", ...last.view, context });
  await settle(frame);
  // screen point of the red axle box inside the iframe
  const pt = await frame.evaluate(() => {
    const V = (window as any).__coach, B = (window as any).__vb;
    const mesh = [...B.tint.entries()].find(([, tone]: any) => tone === "fault")![0];
    const v = mesh.getWorldPosition(new mesh.position.constructor()).project(V.camera);
    const r = document.getElementById("gl")!.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  });
  const box = (await page.locator("#v").boundingBox())!;
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  await page.waitForFunction(() => (window as any).msgs.some((m: any) => m.type === "vb:partSelected"));
  const msg = await page.evaluate(() => (window as any).msgs.find((m: any) => m.type === "vb:partSelected"));
  expect(msg).toEqual({ type: "vb:partSelected", part: "VB-5.8" });
  const card = frame.locator("#vbcase");
  await expect(card).toBeVisible();
  await expect(card).toContainText("This part in this case");
  await expect(card).toContainText("Failed · C4, bogie 2, axle 3, L");
  await expect(card.locator("a")).toHaveAttribute("href", "/cases?part=VB-5.8");
  await page.screenshot({ path: path.join(SHOTS, "viewer-part-card.png") });
});

test("deep link sets coach, camera, layers, explode, look and highlights", async ({ page }) => {
  await page.goto("/viewer/coach.html?coach=MC&pos=C4&part=VB-5.8&cam=bogie&iso=5&explode=60&look=xray"
    + "&hl=VB-5.8:fault:B2-A3-L,VB-5.7:suspect&ui=min");
  await page.waitForFunction(() => (window as any).__vb, null, { timeout: 60_000 });
  await settle(page.mainFrame());
  const s = await probe(page.mainFrame());
  expect(s).toMatchObject({ type: "MC", pos: 4, preset: "bogie", mode: "xray", sel: "VB-5.8", visible: [5] });
  expect(s.explode).toBeCloseTo(0.6);
  expect(toneOf(s, "VB-5.8")).toEqual(["fault"]);
  const box = s.tints.filter((t) => t.code === "VB-5.8");   // B2-A3-L: that one axle box, none of the other three
  expect(box.length).toBeGreaterThan(0);
  for (const t of box) { expect(Math.abs(t.x + 6.1)).toBeLessThan(0.2); expect(t.z).toBeLessThan(-0.9); }
  expect(toneOf(s, "VB-5.7")).toEqual(["suspect"]);
  await page.screenshot({ path: path.join(SHOTS, "viewer-deeplink.png") });
});

test("axle ends as in ICF drawing TS/MC-0-2-001 (V2 manual, Vol II, p. 201)", async ({ page }) => {
  await page.goto("/viewer/coach.html?coach=MC&ui=min");
  await page.waitForFunction(() => (window as any).__vb, null, { timeout: 60_000 });
  // axle number and side of every earthing unit and sensor: axle 1 is at +x; facing it, L is -z
  const ends = (type: string) => page.evaluate((type) => {
    const V = (window as any).__coach;
    V.setCoach(type); V.state.explode = V.state.target = 0;
    V.parts.filter((p: any) => p.bogieRoot).forEach((p: any) => V.splitPlaces(p.g));   // a joined part is cut into its places
    const at = (id: string) => [...new Set(V.parts.filter((p: any) => p.id === id).flatMap((p: any) => p.g.children.map((m: any) => {
      const bogie = p.bogieRoot.position.x > 0 ? 1 : 2, x = m.position.x, z = m.position.z;
      return Math.abs(z) < .9 ? null : (bogie - 1) * 2 + (x > 0 ? 1 : 2) + (z < 0 ? "L" : "R"); 
    }).filter(Boolean)))].sort();
    return { earthing: at("earthing"), sensors: at("speed_sensor"), valves: V.parts.filter((p: any) => p.id === "height_valve").map((p: any) => new Set(p.g.children.map((m: any) => m.position.toArray().join())).size) };
  }, type);
  const SENSORS = ["1R", "2R", "3L", "4L"];
  for (const t of ["MC", "NDTC"]) expect(await ends(t), t).toEqual({ earthing: ["2L", "3R"], sensors: SENSORS, valves: [2, 2] });
  expect(await ends("TC")).toEqual({ earthing: ["1L", "2L", "3R", "4R"], sensors: SENSORS, valves: [2, 2] });
  expect(await ends("DTC")).toEqual({ earthing: ["2L", "3R"], sensors: ["1L", ...SENSORS, "4R"].sort(), valves: [2, 2] });   // 1L and 4R: pulse generators
});

test("cab front to ICF sheet TS/DTC-9-0-001 (V2 manual, Vol II, p. 28), with a nose cone that comes off", async ({ page }) => {
  await page.goto("/viewer/coach.html?coach=DTC&ui=min");
  await page.waitForFunction(() => (window as any).__vb, null, { timeout: 60_000 });
  const size = await page.evaluate(() => {
    const V = (window as any).__coach, T = (window as any).THREE;
    V.setExplode(0); V.state.explode = 0; V.parts.forEach((p: any) => p.g.position.set(0, 0, 0)); V.scene.updateMatrixWorld(true);
    const box = (id: string) => V.parts.filter((p: any) => p.id === id).reduce((b: any, p: any) => b.union(new T.Box3().setFromObject(p.g)), new T.Box3());
    return { roof: box("nose").max.y, door: box("cab_door").getCenter(new T.Vector3()).x, cone: box("nose_cone").max.x, head: box("front_coupler").max.x };
  });
  expect(size.roof).toBeCloseTo(4.18, 1);
  expect(size.door).toBeCloseTo(8.25, 1);
  expect(size.cone).toBeGreaterThan(size.head);      // the coupler fits behind its cover
  const cone = () => page.evaluate(() => (window as any).__coach.parts.find((p: any) => p.id === "nose_cone").g.visible);
  await expect.poll(cone).toBe(true);
  await page.evaluate(() => (window as any).__coach.select("cbc_lock", false));
  await expect.poll(cone).toBe(false);               // a coupler part is picked
  await page.evaluate(() => (window as any).__coach.deselect());
  await expect.poll(cone).toBe(true);
  await page.evaluate(() => document.getElementById("tCone")!.click());
  await expect.poll(cone).toBe(false);
});

test("a still view is not drawn over and over, and a change is drawn at once", async ({ page }) => {
  await page.goto("/viewer/coach.html?coach=TC&ui=min");
  await page.waitForFunction(() => (window as any).__vb, null, { timeout: 60_000 });
  await settle(page.mainFrame());
  await page.waitForTimeout(1500);
  // counted per animation frame, not per second: a frame can take a second on a busy PC without a graphics card
  const draws = (until: { ms: number } | { frames: number }, act?: string) => page.evaluate(([until, act]) => new Promise<number>((ok) => {
    const R = (window as any).__coach.renderer, was = R.render.bind(R);
    let n = 0;
    R.render = (...a: unknown[]) => { n++; was(...a); };
    const done = () => { R.render = was; ok(n); };
    if (act) (window as any).__coach.preset(act);
    if ("ms" in until) { setTimeout(done, until.ms); return; }
    let left = until.frames;
    const tick = () => { if (left-- > 0) requestAnimationFrame(tick); else done(); };
    requestAnimationFrame(tick);
  }), [until, act] as const);
  expect(await draws({ ms: 3000 })).toBeLessThanOrEqual(4);   // once a second
  expect(await draws({ frames: 4 }, "bogie")).toBeGreaterThanOrEqual(3);
});

test("a 20-coach rake: by deep link, by message and from the train tab", async ({ page }) => {
  await page.goto("/viewer/coach.html?coach=NDTC&pos=C13&cars=20");
  await page.waitForFunction(() => (window as any).__coach, null, { timeout: 60_000 });
  await expect(page.locator("#rake .rk")).toHaveCount(20);
  await expect(page.locator("#rake .rk.on")).toHaveAttribute("data-pos", "13");
  await expect(page.locator("#brandSub")).toContainText("Coach 13 of 20");
  await page.evaluate(() => (window as any).__coach.setCars(16));   // C13 is no NDTC on 16 cars: the first NDTC
  await expect(page.locator("#rake .rk")).toHaveCount(16);
  await expect(page.locator("#rake .rk.on")).toHaveAttribute("data-pos", "8");
  await page.evaluate(() => window.postMessage({ type: "vb:view", cars: 20, coach_type: "DTC", coach_position: "C20" }, location.origin));
  await expect(page.locator("#rake .rk.on")).toHaveAttribute("data-pos", "20");
  await page.locator('.tabs button[data-tab="train"]').click();
  await expect(page.locator("#tab-train")).toContainText("BU3: E2 to C10, NDTC · MC · TC · MC");
  await page.locator('#cars button[data-cars="16"]').click();
  await expect(page.locator("#tab-train")).toContainText("BU5: E2 to C10, NDTC · MC · TC · MC");
  await expect(page.locator("#rake .rk")).toHaveCount(16);

  // 8 coaches: BU1 and BU6, no NDTC
  await page.evaluate(() => { const V = (window as any).__coach; V.setCoach("NDTC", 8); V.setCars(8); });
  await expect(page.locator("#rake .rk")).toHaveCount(8);
  await expect(page.locator("#rake .rk.on")).toHaveAttribute("data-pos", "1");
  await expect(page.locator("#tab-train")).toContainText("BU6: C4 to C7, MC · TC · MC · DTC");
  await expect(page.locator("#rake .rk b")).toHaveText(LABELS[8]);
  await page.locator('#rake [data-pos="3"]').click();   // E1: the TC with executive seats
  expect(await page.evaluate(() => (window as any).__coach.state.variant)).toBe("ec");
  await page.evaluate(() => window.postMessage({ type: "vb:view", cars: 8, coach_type: "TC", coach_position: "C6" }, location.origin));
  await expect(page.locator("#tab-train .tag").first()).toHaveText("C5 · TC");
  expect(await page.evaluate(() => (window as any).__coach.state.variant)).toBe("cc");
  await page.evaluate(() => (window as any).__coach.setCoach("NDTC"));   // picking an NDTC goes back to 16
  await expect(page.locator("#rake .rk")).toHaveCount(16);
  await expect(page.locator("#rake .rk.on")).toHaveAttribute("data-pos", "8");
});

test("on a phone the embed shows the notice instead of 3D", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile" });
  const page = await ctx.newPage();
  await page.goto("/viewer/coach.html?ui=min");
  await expect(page.locator("#nomob")).toContainText("3D coach view needs a laptop or PC");
  await expect(page.locator("#nomob")).not.toContainText(/IRIMEE|Ministry/);
  expect(await page.evaluate(() => typeof (window as any).__coach)).toBe("undefined");
  await ctx.close();
});

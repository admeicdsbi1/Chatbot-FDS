// capture-hero.mjs — the landing page's 3D glimpse: still renders of our own coach viewer, and where
// a few parts sit in each picture (for the callouts drawn over it).
//
// The landing shows pictures, not live 3D, so it loads no WebGL (slow on phones and depot PCs).
// Run again whenever the 3D model changes, and commit public/hero/ and data/hero.json:
//     npx next dev -p 3100          (in another terminal)
//     node scripts/capture-hero.mjs [http://localhost:3100]
import { chromium } from "@playwright/test";
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const BASE = process.argv[2] || "http://localhost:3100";
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
const OUT = path.join(ROOT, "public", "hero");

// Each view: the viewer's own deep link (the landing links to it, so a click opens the viewer where
// the picture is), a camera nudge for the framing, and the parts to call out:
// [viewer id, code, label, where in the picture to prefer it (0..1)], so the labels spread out.
const VIEWS = [
  { id: "coach", title: "Driving trailer coach", q: "coach=DTC&cam=assembled", cam: { tYaw: 0.72, tPitch: 0.14, tDist: 30 },
    parts: [["nose", "VB-2.9", "Cab nose", [0.9, 0.6]], ["doors", "VB-2.3", "Plug doors", [0.72, 0.55]], ["rmpu", "VB-1.1", "Roof AC unit", [0.55, 0.38]]] },
  { id: "layers", title: "Every layer, opened up", q: "coach=DTC&cam=iso", cam: { tYaw: -0.62, tPitch: 0.3, tDist: 44 },
    parts: [["cab_desk", "VB-3.11", "Driver desk", [0.65, 0.45]], ["seats", "VB-3.2", "Saloon", [0.45, 0.5]], ["underframe", "VB-4.1", "Underframe", [0.3, 0.66]]] },
  { id: "bogie", title: "Motor bogie", q: "coach=MC&cam=bogie", cam: { tDist: 9, tPitch: 0.16, tYaw: -0.55 },
    parts: [["motor", "VB-5.3", "Traction motor", [0.5, 0.45]], ["wheelset", "VB-5.5", "Wheelset", [0.65, 0.72]], ["primary", "VB-5.9", "Primary springs", [0.28, 0.55]]] },
];

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
fs.mkdirSync(OUT, { recursive: true });
const out = [];
for (const v of VIEWS) {
  await page.goto(`${BASE}/viewer/coach.html?${v.q}&ui=min`);
  await page.waitForFunction(() => window.__vb && window.__coach, null, { timeout: 120_000 });
  await page.addStyleTag({ content: "#sideToggle{display:none!important}" });
  await page.evaluate((cam) => {
    const V = window.__coach;
    V.setScene(true);                 // the night scene: dark ground, lit coach
    V.state.labels = false;           // the landing draws its own callouts
    Object.assign(V.cam, cam);
  }, v.cam);
  // wait until the camera and the explode have arrived, then a few more frames
  await page.waitForFunction(() => {
    const V = window.__coach;
    return Math.abs(V.cam.dist - V.cam.tDist) < 0.05 && Math.abs(V.cam.yaw - V.cam.tYaw) < 0.005
      && Math.abs(V.cam.pitch - V.cam.tPitch) < 0.005 && Math.abs(V.state.explode - V.state.target) < 0.01;
  }, null, { timeout: 120_000 });
  await page.waitForTimeout(1500);
  // where each part sits in the picture, as 0..1: rays from the camera over a grid say which part is
  // seen at each point; a callout goes to the point showing its part nearest its preferred spot
  const callouts = await page.evaluate((parts) => {
    const V = window.__coach, T = window.THREE, rc = new T.Raycaster();
    V.scene.updateMatrixWorld(true);
    const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
    const seen = [];
    for (let gx = 0.06; gx <= 0.94; gx += 0.01) for (let gy = 0.08; gy <= 0.92; gy += 0.01) {
      rc.setFromCamera(new T.Vector2(gx * 2 - 1, 1 - gy * 2), V.camera);
      const hit = rc.intersectObjects(V.scene.children, true).find((h) => h.object.userData.comp && shown(h.object));
      if (hit) seen.push({ x: gx, y: gy, comp: hit.object.userData.comp });
    }
    return parts.map(([id, code, label, [hx, hy]]) => {
      const on = seen.filter((s) => s.comp === id);
      if (!on.length) throw new Error(`${id} is not seen in the picture`);
      const b = on.reduce((a, s) => ((s.x - hx) ** 2 + (s.y - hy) ** 2 < (a.x - hx) ** 2 + (a.y - hy) ** 2 ? s : a));
      return { code, label, x: +b.x.toFixed(3), y: +b.y.toFixed(3) };
    });
  }, v.parts);
  const png = await page.locator("#gl").screenshot();
  for (const [w, suffix] of [[1600, ""], [800, "-sm"]]) {
    const file = path.join(OUT, `${v.id}${suffix}.webp`);
    await sharp(png).resize({ width: w }).webp({ quality: 80 }).toFile(file);
    console.log(`${v.id}${suffix}: ${Math.round(fs.statSync(file).size / 1024)} KB`);
  }
  out.push({ id: v.id, title: v.title, q: v.q, callouts });
}
await browser.close();
fs.writeFileSync(path.join(ROOT, "data", "hero.json"), JSON.stringify({
  about: "The landing's 3D glimpse, written by scripts/capture-hero.mjs: each view's viewer link and where its callouts point (0..1 of the picture).",
  views: out,
}, null, 1) + "\n");
console.log(JSON.stringify(out, null, 1));

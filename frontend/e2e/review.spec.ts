import { test, expect, type Page, type Route } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { AREAS, PLAN, reviewItems } from "../lib/nidaan/review";
import type { Troubleshoot } from "../lib/nidaan/troubleshoot";

// The site review (/review) against a stand-in for backend/review.py.
const DATA: Troubleshoot = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "troubleshoot.json"), "utf8"));
const ITEMS = reviewItems(DATA);
const ITEM = "ddu:emergency-off-loop-triggered:1";
const API = "http://localhost:8000/api/review";

type Call = { method: string; url: string; body: Buffer | null; type: string };
/** An in-memory review API; `down` makes every call fail as with no network. */
async function fakeApi(page: Page) {
  const st = { answers: {} as Record<string, { answer: unknown; updated_at: string; media: unknown[] }>, calls: [] as Call[], down: false };
  await page.route(`${API}**`, async (r: Route) => {
    const q = r.request();
    st.calls.push({ method: q.method(), url: q.url(), body: q.postDataBuffer(), type: q.headers()["content-type"] || "" });
    if (st.down) return r.abort("internetdisconnected");
    const item = decodeURIComponent(q.url().slice(API.length + 1).split("/")[0] || "");
    const entry = () => (st.answers[item] ||= { answer: null, updated_at: "", media: [] });
    if (q.method() === "GET") return r.fulfill({ json: { answers: st.answers } });
    if (q.method() === "PUT") { entry().answer = q.postDataJSON().answer; entry().updated_at = "now"; return r.fulfill({ json: { item } }); }
    if (q.method() === "POST") {
      const body = q.postDataBuffer()!.toString("latin1");
      const kind = body.match(/name="kind"\r\n\r\n(\w+)/)![1], id = body.match(/name="id"\r\n\r\n([\w-]+)/)![1];
      const name = `${kind}-${id}.jpg`;
      if (!entry().media.some((m) => (m as { name: string }).name === name))
        entry().media.push({ name, kind, type: "image/jpeg", size: 1, added_at: "now", url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" });
      return r.fulfill({ json: { item, media: entry().media } });
    }
    return r.fulfill({ status: 405, json: {} });
  });
  return st;
}

async function asRole(page: Page, role: "admin" | "staff") {
  await page.addInitScript((role) => {
    localStorage.setItem("cma.v1.nidaan.session", JSON.stringify({ token: "t", role, expires: Date.now() / 1000 + 3600 }));
  }, role);
}

async function openItem(page: Page, id = ITEM) {
  await page.goto("/review");
  await page.addStyleTag({ content: "nextjs-portal{display:none}" });
  await page.locator(`[data-filter="all"]`).click();
  const card = page.locator(`[data-item=${JSON.stringify(id)}]`);
  await card.locator("summary").click();
  return card;
}

test("the list is every uncertain place in the data, with ids the server accepts", () => {
  const ids = ITEMS.map((i) => i.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const id of ids) expect(id).toMatch(/^[a-z]+:[a-z0-9-]{1,80}(:[0-9]{1,3})?$/);   // backend/review.py ITEM
  const want = [
    ...DATA.groups.filter((g) => !g.part || g.near).map((g) => `ts:${g.id}`),
    ...DATA.enroute.items.filter((e) => !e.part || e.near).map((e) => `driver:${e.id}`),
  ];
  for (const id of want) expect(ids).toContain(id);
  // every scene question is asked, and once: scenes share places (the compressor switch, the MR cocks)
  const steps = DATA.enroute.items.flatMap((e) => e.ddu?.steps || []);
  for (const s of steps) if (s.where || s.near) expect(s.ask || s.site).toBeTruthy();
  const asks = ITEMS.filter((i) => i.kind === "scene").map((i) => i.ask);
  expect(new Set(asks).size).toBe(asks.length);
  expect(new Set(asks)).toEqual(new Set(steps.flatMap((s) => (s.ask ? [s.ask] : []))));
  // a hand-written item's 3D link names a real part, by its own name, on a coach type that has it
  const PARTS: { part_id: string; name: string; coach_types: string[] }[] =
    JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "backend", "data", "parts.json"), "utf8"));
  for (const i of ITEMS.filter((x) => ["model", "photo", "text"].includes(x.kind) && x.guess)) {
    const p = PARTS.find((x) => x.part_id === i.guess!.part);
    expect(p, i.id).toBeTruthy();
    expect(i.guess!.pn, i.id).toBe(p!.name);
    expect(p!.coach_types, i.id).toContain(i.guess!.coach);
  }
  expect(ITEMS.find((i) => i.id === ITEM)).toMatchObject({ quote: "If the EOL triggering is not an intentional action, Then check the MCBs of EOL loop in TC coach." });
});

test("every item has its place in the order, and the list follows it", () => {
  const plan = AREAS.flatMap((a) => PLAN[a]);
  expect(new Set(plan).size).toBe(plan.length);
  expect(ITEMS.map((i) => i.id)).toEqual(plan);   // a line whose item has dropped out of the data is removed from PLAN
  for (const i of ITEMS) {
    expect(PLAN[i.area]).toContain(i.id);
    expect(i.guess?.coach, i.id).not.toBe("NDTC");   // an 8-car rake has no NDTC
    if (i.words) expect(i.shots, i.id).toBeUndefined();   // a question in words asks for no photos
  }
  expect(ITEMS.find((i) => i.id === ITEM)!.shownBy).toBe("Saloon electrical cabinet");
  // settled by ICF's drawings or at the depot on 24 Dec 2026: not asked again
  for (const id of ["model:speed-sensors", "model:earthing-unit", "model:bc-pressure-switch", "photo:driver-desk", "photo:pneumatic-panels", "photo:motor-bogie"])
    expect(plan).not.toContain(id);
});

test("the list goes place by place, and can show only what needs a photo", async ({ page }) => {
  await fakeApi(page);
  await asRole(page, "admin");
  await page.goto("/review");
  await expect(page.locator("[data-group]")).toHaveCount(AREAS.length);
  await page.addStyleTag({ content: "nextjs-portal{display:none}" });
  await page.screenshot({ path: path.join(__dirname, "..", "e2e-shots", "review.png") });
  await page.locator('[data-area="bogie"]').click();
  await expect(page.locator("[data-item]")).toHaveCount(PLAN.bogie.length);
  await expect(page.locator("[data-item]").first()).toHaveAttribute("data-item", "text:axle-ends");
  await page.locator('[data-area="all"]').click();
  await page.locator('[data-how="photo"]').click();
  await expect(page.locator("[data-item]")).toHaveCount(ITEMS.filter((i) => !i.words).length);
  const card = page.locator('[data-item="photo:electrical-cabinet"]');
  await card.locator("summary").click();
  await expect(card.locator("[data-shots] li")).toHaveCount(3);
});

test("a question is answered in words, with no place to pick", async ({ page }) => {
  const api = await fakeApi(page);
  await asRole(page, "admin");
  const card = await openItem(page, "text:axle-ends");
  await expect(card.locator("[data-known]")).toContainText("TS/MC-0-2-001");
  await expect(card.locator("[data-place-select], [data-coach-type], [data-plate]")).toHaveCount(0);
  await card.locator("[data-note]").fill("Yes, axle 2 left and axle 3 right.");
  await card.locator('[data-correct="true"]').click();
  await page.screenshot({ path: path.join(__dirname, "..", "e2e-shots", "review-words.png") });
  await card.locator("[data-save]").click();
  await expect(card).toHaveAttribute("data-status", "answered");
  expect(api.answers["text:axle-ends"].answer).toEqual({ coaches: [], place: "", plate: "", note: "Yes, axle 2 left and axle 3 right.", correct: true });
});

test("the page is for the admin only", async ({ page }) => {
  await fakeApi(page);
  await asRole(page, "staff");
  await page.goto("/review");
  await expect(page.getByText("The site review needs the admin login.")).toBeVisible();
});

test("an answer is sent and the item counts as answered", async ({ page }) => {
  const api = await fakeApi(page);
  await asRole(page, "admin");
  const card = await openItem(page);
  await expect(card).toHaveAttribute("data-status", "open");
  await card.locator('[data-coach-type="DTC"]').click();
  await card.locator("[data-place-select]").selectOption("Cab: back wall panel");
  await card.locator("[data-plate]").fill("PB ISOL SW");
  await card.locator("[data-save]").click();
  await expect(card).toHaveAttribute("data-status", "answered");
  const put = api.calls.find((c) => c.method === "PUT")!;
  expect(decodeURIComponent(put.url)).toBe(`${API}/${ITEM}`);
  expect(JSON.parse(put.body!.toString())).toEqual({ answer: { coaches: ["DTC"], place: "Cab: back wall panel", plate: "PB ISOL SW", note: "", correct: null } });
  await expect(page.locator("[data-counts]")).toHaveText(`1 of ${ITEMS.length} answered`);
});

test("with no network the answer waits on the phone, survives a reload, and goes when the network is back", async ({ page }) => {
  const api = await fakeApi(page);
  await asRole(page, "admin");
  api.down = true;
  const card = await openItem(page);
  await card.locator("[data-note]").fill("Behind the ALP seat.");
  await card.locator("[data-save]").click();
  await expect(card).toHaveAttribute("data-status", "pending");
  await expect(page.locator("[data-waiting]")).toHaveAttribute("data-waiting", "1");

  await page.reload();
  await expect(page.locator("[data-waiting]")).toHaveAttribute("data-waiting", "1");
  expect(api.answers[ITEM]).toBeUndefined();

  api.down = false;
  await page.getByRole("button", { name: "Upload now" }).click();
  await expect(page.locator("[data-waiting]")).toHaveCount(0);
  expect((api.answers[ITEM].answer as { note: string }).note).toBe("Behind the ALP seat.");
});

test("a photo is made small on the phone, and a retried upload keeps its id", async ({ page }) => {
  const api = await fakeApi(page);
  await asRole(page, "admin");
  const card = await openItem(page);
  api.down = true;   // the first try fails
  // a 4000 x 3000 phone photo, made in the page
  const original = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 4000; c.height = 3000;
    const g = c.getContext("2d")!;
    for (let i = 0; i < 400; i++) { g.fillStyle = `hsl(${i * 7},60%,50%)`; g.fillRect((i * 97) % 4000, (i * 61) % 3000, 300, 200); }
    const b: Blob = await new Promise((ok) => c.toBlob((x) => ok(x!), "image/jpeg", 0.95));
    const input = document.querySelector<HTMLInputElement>('[data-item="ddu:emergency-off-loop-triggered:1"] [data-shoot="wide"]')!;
    const dt = new DataTransfer();
    dt.items.add(new File([b], "IMG_0001.jpg", { type: "image/jpeg" }));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return b.size;
  });
  await expect(card.locator('[data-media="waiting"]')).toHaveCount(1);
  const tries = () => api.calls.filter((c) => c.method === "POST");
  await expect.poll(() => tries().length).toBeGreaterThanOrEqual(1);

  api.down = false;
  await page.getByRole("button", { name: "Upload now" }).click();
  await expect(card.locator('[data-media="waiting"]')).toHaveCount(0);
  await expect(card.locator("[data-media^=wide-]")).toHaveCount(1);

  const sent = tries();
  const ids = sent.map((c) => c.body!.toString("latin1").match(/name="id"\r\n\r\n([\w-]+)/)![1]);
  expect(new Set(ids).size).toBe(1);   // the same photo id on every try
  const body = sent.at(-1)!.body!;
  const jpg = body.subarray(body.indexOf(Buffer.from([0xff, 0xd8, 0xff])));
  const sof = jpg.findIndex((b, i) => b === 0xff && (jpg[i + 1] === 0xc0 || jpg[i + 1] === 0xc2));
  const h = jpg.readUInt16BE(sof + 5), w = jpg.readUInt16BE(sof + 7);
  expect([w, h]).toEqual([2400, 1800]);
  expect(jpg.length).toBeLessThan(original / 2);
});

test("a video over 40 MB is refused on the phone, before any upload", async ({ page }) => {
  const api = await fakeApi(page);
  await asRole(page, "admin");
  const card = await openItem(page);
  await card.locator('[data-shoot="video"]').setInputFiles({ name: "clip.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(41 * 1024 * 1024) });
  await expect(card.locator("[data-note-msg]")).toContainText("over 40 MB");
  expect(api.calls.filter((c) => c.method === "POST")).toHaveLength(0);
});

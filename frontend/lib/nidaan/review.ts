import { call } from "./api";
import type { Doc } from "./cards";
import { viewerHref, type Place, type Troubleshoot } from "./troubleshoot";

/**
 * The site review (/review): "where is this on the train?" for every placement the data is unsure of, and what
 * else the app needs to know, answered in words or with photos. Part of the list is worked out from the data,
 * so it follows it:
 *  - a troubleshooting table with no part, or only the nearest modelled one   ts:<table id>
 *  - a driver-display procedure shown on the nearest part                      driver:<procedure id>
 *  - a driver-display scene step with a question (`ask`, ingest/ddu_scenes.json) ddu:<scene>:<step>
 * and part is written here:
 *  - a question that a sentence answers (TEXT below)                           text:<slug>
 *  - a place or a panel that needs a photo (PHOTO below)                       model:<slug>, photo:<slug>
 * Once a placement is fixed in the data its item drops out; its answer stays on the server.
 * PLAN below gives the order: place by place, and in each the most needed first.
 * The API is backend/review.py (admin only).
 */
export type ReviewItem = {
  id: string;
  kind: "equipment" | "driver" | "scene" | "model" | "photo" | "text";
  title: string;
  ask: string;
  quote?: string;                       // the source's own words for the step
  src?: { doc?: Doc; p: number };
  guess?: Place & { href: string };     // what the 3D model shows now
  note?: string;
  known?: string;                       // what a document already says: confirm it on the rake
  shots?: string[];                     // the photos and videos to take, in order
  shownBy?: string;                     // the title of the item whose answer settles this one too
  words?: boolean;                      // a sentence answers it: photos are optional
  area: Area;
};
export type Area = "under" | "bogie" | "inside" | "ends" | "roof" | "rake" | "cases";
export const AREAS: Area[] = ["under", "bogie", "inside", "ends", "roof", "rake", "cases"];

type Draft = Omit<ReviewItem, "area">;
type Written = Omit<Draft, "guess"> & { part?: string; pn?: string; coach?: string };

/** Questions a sentence can answer, at the train or from the desk: no photo needed. */
const TEXT: Written[] = [
  { id: "text:mc-big-tank", kind: "text", title: "MC: is the big tank for water or for air?", part: "VB-4.1", pn: "Underframe with centre sill", coach: "MC",
    ask: "The big tank with bolted covers, across the middle of an MC: is it the fresh water tank, or an MR air tank?",
    known: "ICF's layout (V2 manual, Volume II, p. 29) has a 1,100 litre fresh water tank there. At the depot it was taken for the MR tank. A filling pipe or a water level gauge means water." },
  { id: "text:mc-brake-panel", kind: "text", title: "MC: which panel has its brake cocks?", part: "VB-4.5", pn: "End pneumatic panels and middle pneumatic panel", coach: "MC",
    ask: "Which panel of an MC carries the EP, MR and parking brake cocks, and on which side of the coach is it?",
    known: "Settled on 24 Dec 2026 for the middle skid of a Knorr rake: EP cocks in B02; MR, parking brake and air spring cocks in B01. ICF's layout has no middle panel on an MC; the SSB presentation has one." },
  { id: "text:tc-brake-skid", kind: "text", title: "TC: where does the brake skid hang?", part: "VB-4.1", pn: "Underframe with centre sill", coach: "TC",
    ask: "On a TC, on which side is the brake skid (panels B01 and B02), and what hangs next to it?",
    known: "ICF's layout has it between the transformer and the auxiliary converter; on the coach seen it was not there. The 3D model puts it behind the auxiliary converter, on the right side." },
  { id: "text:battery-switch", kind: "text", title: "DTC: battery disconnector and charger", part: "VB-4.11", pn: "Battery box (110 V DC)", coach: "DTC",
    ask: "Is the box with two square switches and two handles, on the end of the battery box, the battery disconnector? And where is the battery charger?",
    known: "ICF's towing procedure Rev-01 puts the disconnector beside the battery box, on DTCs and NDTCs. The box asked about is K in the question picture ask_4_boxes.jpg." },
  { id: "text:mc-earthing-switch", kind: "text", title: "MC: DC link earthing switch box", part: "VB-4.1", pn: "Underframe with centre sill", coach: "MC",
    ask: "Is the DC link earthing switch box of an MC at the electrical cabinet end or at the other end, and on which side?" },
  { id: "text:faiveley-panels", kind: "text", title: "Faiveley rake: where are the brake cocks?", part: "VB-4.5", pn: "End pneumatic panels and middle pneumatic panel", coach: "TC",
    ask: "On a rake with Faiveley brakes, where are the EP, MR, parking brake and air spring cocks, and what is written on their panel?",
    known: "The Knorr rake is settled (24 Dec 2026): B02 has the EP cocks, B01 the MR, parking brake and air spring cocks, the LB box one bogie's air spring cock. The scenes describe that rake only." },
  { id: "text:axle-ends", kind: "text", title: "MC: earthing units and speed sensors on the axle ends", part: "VB-5.12", pn: "Axle earthing brush", coach: "MC",
    ask: "Does a real MC agree with ICF's drawing: only two earthing units, on axle 2 and axle 3, on opposite sides of the coach?",
    known: "ICF drawing TS/MC-0-2-001 (V2 manual, Volume II, p. 201), facing the axle 1 end: speed sensors on the right of axles 1 and 2 and on the left of axles 3 and 4; earthing units on the left of axle 2 and on the right of axle 3. A TC has an earthing unit on all four axles. The 3D model now follows this." },
  { id: "text:axle-temp-strips", kind: "text", title: "Axle box: temperature strips", part: "VB-5.31", pn: "Axle-bearing temperature probes", coach: "TC",
    ask: "Which coaches carry temperature strips on the axle boxes, and where on the box are they stuck?" },
  { id: "text:air-spring-test-point", kind: "text", title: "Air spring: test point", part: "VB-5.25", pn: "Air-spring levelling valve", coach: "TC",
    ask: "On which side of the air spring is its test point, how far does it stick out, and what is its thread size?",
    known: "Each bogie has two levelling valves, one beside each air spring (V2 manual, Volume II, pp. 410 to 416)." },
  { id: "text:f1-f2-couplers", kind: "text", title: "F1 and F2 couplers", part: "VB-2.31", pn: "Coupler air hoses and jumper cables", coach: "DTC",
    ask: "Are F1 and F2 the electrical jumper couplers on the coach end wall, next to COMS 1 and COMS 2? Which is on the left and which on the right, facing the end wall?",
    known: "The instruction on torque wrenches for inter-vehicle couplers (VB/SMI/E/19, Fig. 1) names F1, F2, COMS 1 and COMS 2 on the end wall. The procedures for a disconnected F1 or F2 do not say where they are." },
  { id: "text:saloon-safety", kind: "text", title: "Alarm units, extinguishers and emergency windows", part: "VB-3.23", pn: "Passenger emergency alarm unit", coach: "TC",
    ask: "How many passenger alarm units, fire extinguishers and emergency windows does one coach have, and where are they?",
    note: "The numbers and places in the 3D model are typical ones." },
  { id: "text:rakes", kind: "text", title: "Which rakes have which brakes?",
    ask: "What is the number of the 8-car Knorr rake seen on 24 Dec 2026, and which rakes at the depot have Faiveley brakes?" },
  { id: "text:order-20-car", kind: "text", title: "20-car rake: order of the painted labels",
    ask: "On a 20-car rake, what is painted on each coach from the front to the rear? In particular, where are E1 and E2?",
    known: "The app uses C1 to C7, E1, E2, C8 to C18. A letter on Rake 87 suggests that E2 is between C11 and C12." },
  { id: "text:case-001", kind: "text", title: "VB-CASE-2026-001", ask: "Has the firm replied, and what does it say was the cause?" },
  { id: "text:case-002", kind: "text", title: "VB-CASE-2026-002", ask: "What did the firm's report on the temperature strips say? And is the label painted on the coach C7?" },
  { id: "text:case-003", kind: "text", title: "VB-CASE-2026-003", ask: "Which rake was it, which of its two DTCs, and are its brakes Knorr or Faiveley?" },
  { id: "text:case-004", kind: "text", title: "VB-CASE-2026-004", ask: "Which rake was it, what did the joint report say, and what has ICF decided about the test point?" },
  { id: "text:case-005", kind: "text", title: "VB-CASE-2026-005", ask: "What did the inquiry find, which cocks were closed, and which rake was it?" },
  { id: "text:case-006", kind: "text", title: "VB-CASE-2026-006", ask: "What does the joint inspection report say was the cause, and what did the temperature strips read?" },
  { id: "text:case-007", kind: "text", title: "VB-CASE-2026-007", ask: "Which rake was it, and what do the firm's report and the brake computer's data say?" },
  { id: "text:case-008", kind: "text", title: "VB-CASE-2026-008", ask: "What was repaired on each of the three doors, which side was the platform on, and which fault codes were stored?" },
  { id: "text:case-009", kind: "text", title: "VB-CASE-2026-009", ask: "Has the node been replaced since 20 Dec 2026, and which fault codes were noted?" },
];

/** Places and labels that only a photo can settle. */
const PHOTO: Written[] = [
  { id: "model:pb-manual-release", kind: "model", title: "Parking brake: manual release handles", part: "VB-5.7", pn: "Compact brake caliper units", coach: "TC",
    ask: "Where on each axle is the parking brake released by hand, and from which side is it reached?",
    known: "ICF's procedure of 22 Jun 2026 releases it at 4 axles (4 places) of the coach; the towing procedure Rev-01 has a handle to pull on each axle.",
    note: "The 3D model does not draw the handles.",
    shots: ["Wide: one bogie from the side, with the handle or cable in view", "Close-up: the handle and its cable", "Wide: the same bogie from the other side, to show whether it can be reached from there"] },
  { id: "model:aux-compressor", kind: "model", title: "Auxiliary compressor (raises the pantograph)", part: "VB-1.6", pn: "Pantograph (25 kV current collector)", coach: "TC",
    ask: "Where is the auxiliary compressor, and what does its plate say?",
    note: "The shop schedules list one with its own dryer; the 3D model does not draw it.",
    shots: ["Wide: where it sits, with the nearest large equipment in view", "Close-up: its plate"] },
  { id: "model:saloon-door", kind: "model", title: "Saloon sliding door: sensor, drive and controller", part: "VB-3.6", pn: "Vestibule partition with touch-free sliding door", coach: "TC",
    ask: "Where are the sliding door's sensor, drive, controller and switch?",
    note: "The practice tables have 22 faults for this door.",
    shots: ["Wide: the partition and door from the saloon", "Close-up: the drive with its cover open, if maintenance has it open", "Close-up: the sensor and the switch"] },
  { id: "photo:electrical-cabinet", kind: "photo", title: "Saloon electrical cabinet", part: "VB-3.9", pn: "Electrical control cabinet (GA: electrical panel)", coach: "TC",
    ask: "Photograph the saloon electrical cabinet open, square-on so every MCB number and label can be read, on one coach of each type if they differ.",
    known: "Each coach has its own emergency brake loop MCB in its panel (24 Dec 2026).",
    note: "The MCBs the scenes name (EBL, EOL, parking brake) are here; the SMI does not give their numbers. The labels cannot be read in the video sent earlier.",
    shots: ["Wide: the coach end with the cabinet in view", "Close-up: the MCB rows square-on, every number and label readable, on one DTC, one MC and one TC", "Close-up: the list inside the cabinet door, if there is one"] },
  { id: "photo:front-coupler", kind: "photo", title: "Front coupler and hoses behind the nose cone", part: "VB-2.14", pn: "Front coupler (behind the nose cone)", coach: "DTC",
    ask: "Photograph the front coupler with its BP and MR hoses and angle cocks, only if the nose cover is already off.",
    note: "For the towing case.",
    shots: ["Wide: the open nose from the front", "Close-up: the hoses and angle cocks with their plates"] },
  { id: "photo:tc-roof", kind: "photo", title: "Roof of the TC: pantograph, VCB and the rest", part: "VB-1.7", pn: "Vacuum Circuit Breaker (VCB)", coach: "TC",
    ask: "In what order do the pantograph, VCB, voltage transformer, surge arrester and earthing switch sit on the roof?",
    known: "ICF's layout (V2 manual, Volume II, p. 30) shows them all in a low part of the roof at the electrical-panel end, about 4.4 m long, with an AC unit next to it. The pantograph is on the inner side. The order of the other items cannot be read there, so the model shows it approximately.",
    note: "Only from a safe place such as a foot overbridge. Go to the roof platform only with the OHE off, earthed and a permit in hand.",
    shots: ["Wide: the whole roof from above", "Close-up: each item, only from the roof platform under a permit"] },
];

/** The list, place by place, the most needed first in each. What is settled is taken off it (the answer stays on
 *  the server); a new item from the data that is not here comes last, under "Inside". */
export const PLAN: Record<Area, string[]> = {
  under: ["text:mc-brake-panel", "text:faiveley-panels", "text:battery-switch", "text:tc-brake-skid", "text:mc-big-tank",
    "text:mc-earthing-switch", "ddu:mr-pressure-low:6", "model:aux-compressor", "ts:monoblock-water-pump-cec"],
  bogie: ["text:axle-ends", "model:pb-manual-release", "text:air-spring-test-point", "text:axle-temp-strips"],
  inside: ["ddu:emergency-off-loop-triggered:1", "photo:electrical-cabinet", "model:saloon-door", "text:saloon-safety", "ts:pail-light-ensave"],
  ends: ["text:f1-f2-couplers", "driver:f1-coupler-disconnected-while-running", "driver:f2-coupler-disconnected-while-running", "photo:front-coupler"],
  roof: ["photo:tc-roof"],
  rake: ["text:rakes", "text:order-20-car"],
  cases: ["text:case-001", "text:case-002", "text:case-003", "text:case-004", "text:case-005", "text:case-006", "text:case-007", "text:case-008", "text:case-009"],
};
/** Items from the data: those a sentence answers, and the item that settles them too. */
const EXTRA: Record<string, { words?: boolean; shownBy?: string }> = {
  "ddu:mr-pressure-low:6": { words: true },
  "ddu:emergency-off-loop-triggered:1": { shownBy: "photo:electrical-cabinet" },
  "driver:f1-coupler-disconnected-while-running": { words: true, shownBy: "text:f1-f2-couplers" },
  "driver:f2-coupler-disconnected-while-running": { words: true, shownBy: "text:f1-f2-couplers" },
  "ts:monoblock-water-pump-cec": { words: true },
  "ts:pail-light-ensave": { words: true },
};
const PLACED = new Map(AREAS.flatMap((area) => PLAN[area].map((id) => [id, area] as const)));
const ORDER = [...PLACED.keys()];

const guess = (x: Place) => (x.part ? { ...x, href: viewerHref(x) } : undefined);

export function reviewItems(d: Troubleshoot): ReviewItem[] {
  const manual = d.docs[d.trouble_doc], smi = d.docs[d.enroute.d];
  const out: Draft[] = [];
  for (const g of d.groups) {
    if (g.part && !g.near) continue;
    out.push({
      id: `ts:${g.id}`, kind: "equipment", title: g.name, src: { doc: manual, p: g.p }, guess: guess(g),
      ask: g.part ? `Where is the ${g.name}? The 3D model has no such part and shows the nearest one.` : `Where is the ${g.name} on the train?`,
    });
  }
  for (const e of d.enroute.items) {
    if (e.part && !e.near) continue;
    out.push({
      id: `driver:${e.id}`, kind: "driver", title: e.t, src: { doc: smi, p: e.p }, guess: guess(e),
      ask: `Where is the equipment for “${e.t}”? The 3D model shows the nearest part.`,
    });
  }
  const asked = new Set<string>();   // scenes share places (one EP cock, one compressor switch): ask each once
  for (const e of d.enroute.items) {
    e.ddu?.steps.forEach((st, k) => {
      if (!st.ask || asked.has(st.ask)) return;
      asked.add(st.ask);
      const coach = st.at === "cab" || st.part === "VB-4.10" ? "DTC" : "TC";   // on every rake (8 cars have no NDTC)
      out.push({
        id: `ddu:${e.id}:${k + 1}`, kind: "scene", title: `${e.t} · step ${k + 1}`, ask: st.ask, quote: st.t,
        src: { doc: smi, p: st.p }, note: st.where,
        guess: guess({ part: st.part, pn: st.pn, coach, layer: st.layer, near: st.near }),
      });
    });
  }
  for (const m of [...TEXT, ...PHOTO]) {
    const { part, pn, coach, ...rest } = m;
    out.push({ ...rest, guess: part ? guess({ part, pn, coach }) : undefined });
  }
  const title = (id?: string) => out.find((i) => i.id === id)?.title;
  const at = (i: Draft) => (PLACED.has(i.id) ? ORDER.indexOf(i.id) : ORDER.length);
  return out
    .sort((a, b) => at(a) - at(b))
    .map((i) => ({ ...i, words: i.kind === "text" || !!EXTRA[i.id]?.words, shownBy: title(EXTRA[i.id]?.shownBy), area: PLACED.get(i.id) ?? "inside" }));
}

/** Where on the train: the choices of the answer form (free text goes in the note). */
export const PLACES = [
  "Cab: driver desk", "Cab: back wall panel", "Cab: other",
  "Saloon: electrical cabinet", "Saloon: other", "Vestibule / door area",
  "Underframe: left side", "Underframe: right side", "Underframe: middle",
  "Bogie", "End pneumatic panel", "Middle pneumatic panel", "Roof",
  "Between coaches (coupler, gangway)", "Not on this train", "Other (see note)",
];
export const COACHES = ["DTC", "MC", "TC", "NDTC"] as const;

export type Answer = { coaches: string[]; place: string; plate: string; note: string; correct: boolean | null };
export const EMPTY: Answer = { coaches: [], place: "", plate: "", note: "", correct: null };
export type MediaKind = "wide" | "close" | "video";
export type Media = { name: string; kind: MediaKind; type: string; size: number; added_at: string; url: string };
export type Saved = { answer: Answer | null; updated_at: string | null; media: Media[] };

export const listAnswers = () => call<{ answers: Record<string, Saved> }>("/api/review").then((r) => r.answers);
export const saveAnswer = (item: string, answer: Answer) =>
  call<{ updated_at: string }>(`/api/review/${encodeURIComponent(item)}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answer }),
  });
export function uploadMedia(item: string, kind: MediaKind, id: string, blob: Blob) {
  const fd = new FormData();
  fd.append("kind", kind);
  fd.append("id", id);
  fd.append("file", blob, `${kind}-${id}`);
  return call<{ media: Media[] }>(`/api/review/${encodeURIComponent(item)}/media`, { method: "POST", body: fd });
}
export const deleteMedia = (item: string, name: string) =>
  call<{ media: Media[] }>(`/api/review/${encodeURIComponent(item)}/media/${encodeURIComponent(name)}`, { method: "DELETE" });

export const MAX_VIDEO = 40 * 1024 * 1024;   // backend/review.py MAX_VIDEO
export const PHOTO_EDGE = 2400;   // plates and MCB numbers stay readable in a photo of a whole panel

/** A photo made small enough to send from a pit line: longest side PHOTO_EDGE px, JPEG. The phone's
 *  rotation is applied. Null when this browser cannot read the format (e.g. HEIC outside Safari). */
export async function shrink(f: Blob): Promise<Blob | null> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(f, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  const k = Math.min(1, PHOTO_EDGE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((ok) => c.toBlob((b) => ok(b), "image/jpeg", 0.82));
}

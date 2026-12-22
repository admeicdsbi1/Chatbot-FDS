import { call } from "./api";
import type { Doc } from "./cards";
import { viewerHref, type Place, type Troubleshoot } from "./troubleshoot";

/**
 * The site review (/review): "where is this on the train?" for every placement the data is unsure of,
 * answered at the depot with photos. The list is worked out from the data, so it follows it:
 *  - a troubleshooting table with no part, or only the nearest modelled one   ts:<table id>
 *  - a driver-display procedure shown on the nearest part                      driver:<procedure id>
 *  - a driver-display scene step with a question (`ask`, ingest/ddu_scenes.json) ddu:<scene>:<step>
 *  - a 3D model position drawn without a drawing (MODEL below)                 model:<slug>
 *  - a reference photo the explorer and scenes would use (PHOTO below)         photo:<slug>
 * Once a placement is fixed in the data its item drops out; its answer stays on the server.
 * The API is backend/review.py (admin only).
 */
export type ReviewItem = {
  id: string;
  kind: "equipment" | "driver" | "scene" | "model" | "photo";
  title: string;
  ask: string;
  quote?: string;                       // the source's own words for the step
  src?: { doc?: Doc; p: number };
  guess?: Place & { href: string };     // what the 3D model shows now
  note?: string;
};

/** 3D model positions drawn without a drawing: the parts the explorer and the scenes send people to
 *  that the viewer grades "General" (from general engineering, not the reference documents). */
type ModelItem = Omit<ReviewItem, "guess"> & { part?: string; pn?: string; coach?: string };
const GENERAL = "Drawn from general engineering, not from a drawing.";
const MODEL: ModelItem[] = [
  { id: "model:ndtc-compressor", kind: "model", title: "Main air compressor on the NDTC", part: "VB-4.10", pn: "Oil-free air compressor and air dryer", coach: "NDTC",
    ask: "Where under the NDTC are the main air compressor and its dryer?", note: "Drawn in a free underframe bay (21 Dec 2026), not from a drawing." },
  { id: "model:ndtc-battery", kind: "model", title: "Battery box on the NDTC", part: "VB-4.11", pn: "Battery box (110 V DC)", coach: "NDTC",
    ask: "Where under the NDTC is the battery box?", note: "Drawn in a free underframe bay (21 Dec 2026), not from a drawing." },
  { id: "model:bc-pressure-switch", kind: "model", title: "BC pressure switch", part: "VB-5.29", pn: "Brake cylinder units", coach: "TC",
    ask: "Where is a coach's BC pressure switch, the one the Min1 brake applied loop screen reads: which panel, and what does its plate say?",
    note: "The procedure for EP stuck through the BC pressure switch points here. The 3D model shows the brake cylinders; the switch is not drawn, and the SMI does not say where it is." },
  { id: "model:f1-f2-couplers", kind: "model", title: "F1 and F2 couplers", part: "VB-2.31", pn: "Coupler air hoses and jumper cables", coach: "DTC",
    ask: "Which are the F1 and F2 couplers, where are they, and what do their plates say?",
    note: `The SMI names them (pp. 89–90) but not where they are; the 3D model shows the coupler hoses and jumper cables. ${GENERAL}` },
  { id: "model:speed-sensors", kind: "model", title: "Axle speed sensors", part: "VB-5.20", pn: "Axle speed sensors", coach: "MC",
    ask: "On which axle boxes, and on which side, are the speed sensors?",
    note: `The axle lock procedure points here. ${GENERAL}` },
  { id: "model:earthing-unit", kind: "model", title: "Axle earthing unit (ERCU)", part: "VB-5.12", pn: "Axle earthing brush", coach: "MC",
    ask: "Which axle ends carry the axle earthing unit (ERCU)?",
    note: `Its troubleshooting table points here. ${GENERAL}` },
];

/** Photos of the real train the explorer and the scenes would use: panels the remaining procedures are
 *  worked on, and the desk and display the scenes redraw. */
const PHOTO: ModelItem[] = [
  { id: "photo:crw-panel", kind: "photo", title: "CRW panel: whole, and each switch",
    ask: "Photograph the whole CRW panel square-on so every switch and MCB plate can be read; then close-ups of the CAB SELECTOR, TRACTION SELECTION and BAL ISO switches and the CCU MCB (061-F02).",
    note: "The procedures still without a scene are worked on this panel (SMI pp. 78–90)." },
  { id: "photo:shunting-panel", kind: "photo", title: "Shunting operation panel on the driver desk", part: "VB-3.11", pn: "Driver's cab: desk, displays and seat", coach: "DTC",
    ask: "Photograph the shunting operation panel square-on so each switch and push button can be read: Mode Selector, Direction selection, TE/BE switch (33 / 67 / 100 %), Drive and Brake push buttons, Speed limit push button.",
    note: "For shunting through the redundant master controller (SMI pp. 87–88)." },
  { id: "photo:driver-desk", kind: "photo", title: "Driver desk, whole", part: "VB-3.11", pn: "Driver's cab: desk, displays and seat", coach: "DTC",
    ask: "Photograph the whole driver desk from the driver's seat; then close-ups of the lamp panel (MIN 1 BRK APPLIED, Min1 AS FAILED and the rest), the master controller and the auto brake handle.",
    note: "Every scene's cab steps show the desk of the 3D model; a real photo lets them match the train." },
  { id: "photo:ddu-screens", kind: "photo", title: "Driver display (DDU) screens", part: "VB-3.11", pn: "Driver's cab: desk, displays and seat", coach: "DTC",
    ask: "Photograph the DDU square-on: the main screen with its legend buttons at the bottom right, and one legend's help screen.",
    note: "The scenes redraw the DDU from the SMI's screen prints; a real photo lets the redraw match the train." },
  { id: "photo:pneumatic-panels", kind: "photo", title: "Pneumatic panels, end and middle", part: "VB-4.5", pn: "End pneumatic panels and middle pneumatic panel", coach: "TC",
    ask: "Photograph each pneumatic panel (end and middle) square-on so every cock and its plate can be read, on one coach of each type if they differ.",
    note: "The scenes' EP, BP, MR and parking-brake isolation cocks are on these panels; the SMI does not say which is on which." },
  { id: "photo:electrical-cabinet", kind: "photo", title: "Saloon electrical cabinet", part: "VB-3.9", pn: "Electrical control cabinet (GA: electrical panel)", coach: "TC",
    ask: "Photograph the saloon electrical cabinet open, square-on so every MCB number and label can be read, on one coach of each type if they differ.",
    note: "The MCBs the scenes name (EBL, EOL, parking brake) are here; the SMI does not give their numbers." },
];

const guess = (x: Place) => (x.part ? { ...x, href: viewerHref(x) } : undefined);

export function reviewItems(d: Troubleshoot): ReviewItem[] {
  const manual = d.docs[d.trouble_doc], smi = d.docs[d.enroute.d];
  const out: ReviewItem[] = [];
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
      const coach = st.at === "cab" ? "DTC" : "NDTC";
      out.push({
        id: `ddu:${e.id}:${k + 1}`, kind: "scene", title: `${e.t} · step ${k + 1}`, ask: st.ask, quote: st.t,
        src: { doc: smi, p: st.p }, note: st.where,
        guess: guess({ part: st.part, pn: st.pn, coach, layer: st.layer, near: st.near }),
      });
    });
  }
  for (const m of [...MODEL, ...PHOTO]) {
    const { part, pn, coach, ...rest } = m;
    out.push({ ...rest, guess: part ? guess({ part, pn, coach }) : undefined });
  }
  return out;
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
export const PHOTO_EDGE = 1600;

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

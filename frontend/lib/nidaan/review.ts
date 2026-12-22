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
 * Once a placement is fixed in the data its item drops out; its answer stays on the server.
 * The API is backend/review.py (admin only).
 */
export type ReviewItem = {
  id: string;
  kind: "equipment" | "driver" | "scene" | "model";
  title: string;
  ask: string;
  quote?: string;                       // the source's own words for the step
  src?: { doc?: Doc; p: number };
  guess?: Place & { href: string };     // what the 3D model shows now
  note?: string;
};

/** 3D model positions drawn without a drawing. */
type ModelItem = Omit<ReviewItem, "guess"> & { part: string; pn: string; coach: string };
const MODEL: ModelItem[] = [
  { id: "model:ndtc-compressor", kind: "model", title: "Main air compressor on the NDTC", part: "VB-4.10", pn: "Oil-free air compressor and air dryer", coach: "NDTC",
    ask: "Where under the NDTC are the main air compressor and its dryer?", note: "Drawn in a free underframe bay (21 Dec 2026), not from a drawing." },
  { id: "model:ndtc-battery", kind: "model", title: "Battery box on the NDTC", part: "VB-4.11", pn: "Battery box", coach: "NDTC",
    ask: "Where under the NDTC is the battery box?", note: "Drawn in a free underframe bay (21 Dec 2026), not from a drawing." },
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
  for (const m of MODEL) {
    const { part, pn, coach, ...rest } = m;
    out.push({ ...rest, guess: guess({ part, pn, coach }) });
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

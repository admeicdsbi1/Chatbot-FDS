// The troubleshooting explorer, built by ingest/build_troubleshoot.py into data/troubleshoot.json.
// Fault tables come from the IRCAMTECH Troubleshooting Manual Vol-2 (2023), the driver-display
// procedures from the SMI En-route Troubleshooting; where each sits on the coach is the
// hand-written ingest/troubleshoot_map.json.
import type { Doc, Fault } from "./cards";

/** Where a fault table or procedure is shown on the 3D coach (absent: not placed yet). */
export type Place = { part?: string; pn?: string; coach?: string; layer?: number; near?: boolean; card?: boolean; cam?: string };
export type TGroup = Place & { id: string; name: string; sec: string; p: number; cols: string[]; rows: Fault[] };
export type TProc = Place & { id: string; t: string; p: number };
export type Troubleshoot = {
  trouble_doc: string;
  docs: Record<string, Doc>;
  groups: TGroup[];
  enroute: { d: string; items: TProc[] };
};

/** The viewer camera that best shows a part of each layer (see viewer-bridge.js CAMERAS);
 *  the map's `cam` overrides it for a part the layer's view does not show well. */
export const CAMERA_OF_LAYER: Record<number, string> = {
  1: "roof", 2: "exploded", 3: "saloon", 4: "underframe", 5: "bogie",
};
export const cameraFor = (x: Place) => x.cam || CAMERA_OF_LAYER[x.layer || 0];

/** Whether a table's middle column lists causes (most do; the transformer's lists immediate actions). */
export const listsCauses = (cols: string[]) => cols.length >= 3 && /cause|reason|observation/i.test(cols[1]);

export const viewerHref = (x: Place) =>
  x.part ? `/viewer/coach.html?coach=${encodeURIComponent(x.coach || "DTC")}&part=${encodeURIComponent(x.part)}` : "/viewer/coach.html";

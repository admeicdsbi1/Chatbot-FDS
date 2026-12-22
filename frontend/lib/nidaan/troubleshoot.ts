// The troubleshooting explorer, built by ingest/build_troubleshoot.py into data/troubleshoot.json.
// Fault tables come from the IRCAMTECH Troubleshooting Manual Vol-2 (2023), the driver-display
// procedures from the SMI En-route Troubleshooting; where each sits on the coach is the
// hand-written ingest/troubleshoot_map.json.
import type { Doc, Fault } from "./cards";

/** Where a fault table or procedure is shown on the 3D coach (absent: not placed yet). */
export type Place = { part?: string; pn?: string; coach?: string; layer?: number; near?: boolean; card?: boolean; cam?: string };
export type TGroup = Place & { id: string; name: string; sec: string; p: number; cols: string[]; rows: Fault[] };
/** One isolation step of a driver-display scene, quoted from the SMI (ingest/ddu_scenes.json).
 *  at: the coach it is shown on: "fault" = the marked coach, "cab" = the leading DTC, "bu" = the
 *  DTC/NDTC of the marked coach's basic unit. */
export type DduStep = {
  /** the site review's question, where the step's place is uncertain (see lib/nidaan/review.ts) */
  ask?: string;
  t: string; p: number; case?: string; key?: string; at: "fault" | "cab" | "bu";
  part?: string; pn?: string; layer?: number; cam?: string; tone?: "fault" | "info"; near?: boolean; mark?: boolean; where?: string;
};
export type DduScene = {
  /** start: the coach marked when the scene opens; effect: absent where the SMI states none */
  unit: "coach" | "bu"; start?: number; faults: string[]; faults_p: number; effect?: string; legend: string; lamp?: string;
  title: string; screen_p: number; text_p?: number; conditions?: string[]; softkeys: string[]; steps: DduStep[];
};
export type TProc = Place & { id: string; t: string; p: number; ddu?: DduScene };

/** The viewer's 16-coach rake (public/viewer/coach/data2.js FORMATION; a test keeps them equal),
 *  in basic units of four. */
export const FORMATION = ["DTC", "MC", "TC", "MC", "NDTC", "MC", "TC", "MC", "NDTC", "MC", "TC", "MC", "MC", "TC", "MC", "DTC"];
export const buOf = (pos: number) => Math.floor((pos - 1) / 4);
/** The coach of a basic unit that carries its compressor: its DTC or NDTC. */
export const trailerOf = (pos: number) => {
  const first = buOf(pos) * 4 + 1;
  return [0, 1, 2, 3].map((k) => first + k).find((p) => FORMATION[p - 1] === "DTC" || FORMATION[p - 1] === "NDTC")!;
};
export function stepPos(s: DduStep, marked: number) {
  return s.at === "cab" ? 1 : s.at === "bu" ? trailerOf(marked) : marked;
}
/** What the 3D coach shows for a step: its coach, the part in red (or blue for a check), flown in to. */
export function stepView(s: DduStep, marked: number) {
  const tone = s.tone || (s.at === "cab" ? "info" : "fault");
  const base = { type: "vb:view", coach_position: "C" + stepPos(s, marked), labels: "focus" };
  if (!s.part) return { ...base, camera: "assembled" };
  return {
    ...base, focus_part: s.part, camera: s.cam || CAMERA_OF_LAYER[s.layer || 0],
    highlight: [{ part_id: s.part, tone }], zoom: true, pulse: tone === "fault",
    // a blue highlight is not drawn through the body, so show only the part's layer
    ...(tone === "fault" ? {} : { isolate_layers: [s.layer] }),
  };
}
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

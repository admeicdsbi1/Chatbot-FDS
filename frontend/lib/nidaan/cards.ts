// Component cards, built by ingest/build_cards.py into data/cards.json.
// Basics are hand-written principles; schedule, faults and instructions come from the
// Indian Railways documents, each line with its page. Types and helpers only: the data
// itself is in cards-data.ts, which only server components import.
export type ScheduleItem = { x: string; s: string[]; p: number };
export type ScheduleGroup = { g: string; n: string; daily: boolean; p: number; items: ScheduleItem[] };
export type FaultEntry = { a: string[]; b: string[]; p: number };
export type Fault = { f: string; c: FaultEntry[] };
export type FaultTable = { sec: string; p: number; cols: string[]; rows: Fault[] };
export type SafetyRef = { d: string; p: number; x: string };
export type Cite = { s: "hb" | "wp"; p?: number[]; a?: string; u?: string };
export type Doc = { t: string; u: string; n: string; dt: string; draft?: boolean };

export type Card = {
  id: string;
  name: string;
  short: string;
  coaches: string[];
  layer: number;
  what: string;
  how: string;
  cite: Cite[];
  schedule: ScheduleGroup[];
  faults: FaultTable[];
  safety: SafetyRef[];
  library: { documents: number; passages: number };
};

export type Cards = {
  schedules: Record<string, { t: string; every: string }>;
  schedules_p: number;
  schedule_doc: string;
  trouble_doc: string;
  sources: { hb: { t: string; note: string }; wp: { t: string; lic: string; lu: string } };
  docs: Record<string, Doc>;
  cards: Record<string, Card>;
};

/** Schedule columns in the order of the maintenance matrix. */
export const SCHEDULES = ["D", "T", "M", "Q", "9M", "SS1", "SS2", "SS3"];

/** Where the 3D viewer groups the part; cards follow the same order. */
export const LAYERS: Record<number, string> = {
  1: "Roof and air-conditioning",
  2: "Body and doors",
  3: "Saloon interior",
  4: "Underframe and propulsion",
  5: "Bogies",
};

export const pageUrl = (d: Doc | undefined, p: number) => (d?.u ? `${d.u}#page=${p}` : undefined);

export const askUrl = (c: Card) =>
  "/?ask=" + encodeURIComponent(`Vande Bharat ${c.short} (${c.id}): common defects, their causes and the checks to do`);

export const viewerUrl = (c: Card) =>
  `/viewer/coach.html?coach=${encodeURIComponent(c.coaches[0] || "DTC")}&part=${encodeURIComponent(c.id)}`;

// The CAI explainer: ICF's Coach Alteration Instructions in plain words, written by hand in
// ingest/cai/*.json and built into data/cai.json by ingest/build_cai.py (its fields are described there).
import type { Doc } from "./cards";

/** A line of the CAI with its page. k "reading": our own, not in the CAI; "differs": the CAI is unclear there. */
export type Line = { t: string; p?: number; q?: string; fig?: number; k?: "reading" | "differs" };
export type Fig = { src: string; w: number; h: number; p: number; cap: string };
export type Cai = {
  id: string; doc: string; no: string; date: string; cat: "A" | "B" | null; area: string;
  title: string; crux: string; why: string; before: string; after: string;
  coaches: string[]; applies: string; when: string;
  view: { part: string; name: string; coach: string; cam: string; near?: boolean; also?: string[]; card: boolean };
  material?: Line[]; tools?: string[]; safety?: Line[]; steps: Line[];
  variants?: { t: string; how: string; p: number; fig?: number }[];
  check?: Line[]; notes?: Line[]; drawings?: string[]; related?: string[]; figs: Fig[];
};
export type CaiData = { areas: string[]; docs: Record<string, Doc>; items: Cai[] };

export const catOf = (c: Cai) => c.cat || "none";

const words = (s: string) => s.toLowerCase().replace(/\s+/g, " ");
/** Everything of a CAI that the search looks in. */
export const searchText = (c: Cai) => words([
  c.no, c.title, c.crux, c.why, c.before, c.after, c.area, c.applies, c.view.name, ...c.coaches, ...(c.drawings || []),
  ...(c.material || []).map((m) => m.t), ...c.steps.map((s) => s.t),
].join(" "));
export const matches = (text: string, q: string) => words(q).trim().split(" ").every((w) => text.includes(w));

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dateText = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };

/** What the 3D coach shows for a CAI: the place of the change in amber, with only its names. */
export const caiView = (c: Cai) => ({
  type: "vb:view", labels: "step", coach_type: c.view.coach, focus_part: c.view.part, camera: c.view.cam, zoom: true,
  highlight: [c.view.part, ...(c.view.also || [])].map((part_id) => ({ part_id, tone: "suspect" })),
});

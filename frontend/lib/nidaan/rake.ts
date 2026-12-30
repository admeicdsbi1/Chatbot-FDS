// The Vande Bharat chair-car rake, in basic units of four. One copy of the formation for the app;
// the viewer's is public/viewer/coach/data2.js FORMATIONS and the validator's backend/case_validate.py
// FORMATIONS (a test keeps the viewer's equal to this one).
import type { Case } from "./types";

/** The ICF formation revised 12/2021 (layout drawings TS/DTC-9-0-001 ff., IRCAMTECH Maintenance
 *  Manual V2.0 Vol II ch.1): the two middle units meet at their NDTCs, C8 and C9. The 20-car rake
 *  has one more NDTC-MC-TC-MC unit; the 8-car rake is the two end units (VB/SMI/E/02 Annexure-A). (The two 2019 rakes keep the older order, NDTC at C5 and C9.) */
export const FORMATIONS = {
  8: ["DTC", "MC", "TC", "MC", "MC", "TC", "MC", "DTC"],
  16: ["DTC", "MC", "TC", "MC", "MC", "TC", "MC", "NDTC", "NDTC", "MC", "TC", "MC", "MC", "TC", "MC", "DTC"],
  20: ["DTC", "MC", "TC", "MC", "MC", "TC", "MC", "NDTC", "NDTC", "MC", "TC", "MC", "NDTC", "MC", "TC", "MC", "MC", "TC", "MC", "DTC"],
};
export type Cars = keyof typeof FORMATIONS;
export const CARS: Cars[] = [8, 16, 20];

/** The basic-unit numbers the driver display (TCMS) shows: an 8-car rake has BU1 and BU6, a 16-car
 *  rake adds BU2 and BU5, a 20-car rake BU3 (its ACU screen is pictured in VB/SMI/E/26, p. 4). */
export const BU_NAMES: Record<Cars, number[]> = { 8: [1, 6], 16: [1, 2, 5, 6], 20: [1, 2, 3, 5, 6] };

/** What is painted on each coach. The executive coaches are E1 and E2 (on 8 cars the first TC, E1; on 16
 *  and 20 cars the two NDTCs in the middle) and the C numbers leave them out, so the last coach of a 16-car
 *  rake is C14. A coach_position ("C9") is always the place counted from the front; show its label. */
export const LABELS = Object.fromEntries(Object.entries(FORMATIONS).map(([n, f]) => {
  let c = 0;
  const exec = n === "8" ? [3] : [8, 9];
  return [n, f.map((_, i) => exec.includes(i + 1) ? `E${exec.indexOf(i + 1) + 1}` : `C${++c}`)];
})) as Record<Cars, string[]>;

export const carsOf = (c: Case): Cars => ({ "VB-8": 8, "VB-20": 20 } as Record<string, Cars>)[c.incident.formation || ""] ?? 16;
/** A Vande Bharat chair-car case; a Namo Bharat (NBRR) one has no 3D coach and no rake strip. */
export const isVB = (c: Case) => c.incident.formation !== "NBRR";
/** The painted label of a case's coach position; a Namo Bharat position is shown as the case gives it. */
export const labelIn = (c: Case, pos: string) => (isVB(c) && LABELS[carsOf(c)][+pos.slice(1) - 1]) || pos;
/** The basic unit of a coach position, counted 0, 1, 2… from C1 (BU_NAMES gives its number). */
export const buOf = (pos: number) => Math.floor((pos - 1) / 4);
/** The coach of a basic unit that carries its compressor: its DTC or NDTC. */
export const trailerOf = (pos: number, cars: Cars = 16) => {
  const first = buOf(pos) * 4 + 1;
  return [0, 1, 2, 3].map((k) => first + k).find((p) => FORMATIONS[cars][p - 1] === "DTC" || FORMATIONS[cars][p - 1] === "NDTC")!;
};

/** The embedded 3D viewer, opened on the coach type it will first show, so that it builds one coach and not two. */
export const viewerSrc = (coach?: string | null) => "/viewer/coach.html?ui=min" + (coach ? `&coach=${encodeURIComponent(coach)}` : "");

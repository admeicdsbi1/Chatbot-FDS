// The Vande Bharat chair-car rake, in basic units of four. One copy of the formation for the app;
// the viewer's is public/viewer/coach/data2.js FORMATIONS and the validator's backend/case_validate.py
// FORMATIONS (a test keeps the viewer's equal to this one).
import type { Case } from "./types";

/** The ICF formation revised 12/2021 (layout drawings TS/DTC-9-0-001 ff., IRCAMTECH Maintenance
 *  Manual V2.0 Vol II ch.1): the two middle units meet at their NDTCs, C8 and C9. The 20-car rake
 *  has one more NDTC-MC-TC-MC unit. (The two 2019 rakes keep the older order, NDTC at C5 and C9.) */
export const FORMATIONS = {
  16: ["DTC", "MC", "TC", "MC", "MC", "TC", "MC", "NDTC", "NDTC", "MC", "TC", "MC", "MC", "TC", "MC", "DTC"],
  20: ["DTC", "MC", "TC", "MC", "MC", "TC", "MC", "NDTC", "NDTC", "MC", "TC", "MC", "NDTC", "MC", "TC", "MC", "MC", "TC", "MC", "DTC"],
};
export type Cars = keyof typeof FORMATIONS;
export const CARS: Cars[] = [16, 20];

/** The basic-unit numbers the driver display (TCMS) shows: a 16-car rake has BU1, BU2, BU5, BU6;
 *  a 20-car rake adds BU3 (as named in the depots' failure reports). */
export const BU_NAMES: Record<Cars, number[]> = { 16: [1, 2, 5, 6], 20: [1, 2, 3, 5, 6] };

export const carsOf = (c: Case): Cars => (c.incident.formation === "VB-20" ? 20 : 16);
/** A Vande Bharat chair-car case; a Namo Bharat (NBRR) one has no 3D coach and no rake strip. */
export const isVB = (c: Case) => c.incident.formation !== "NBRR";
/** The basic unit of a coach position, counted 0, 1, 2… from C1 (BU_NAMES gives its number). */
export const buOf = (pos: number) => Math.floor((pos - 1) / 4);
/** The coach of a basic unit that carries its compressor: its DTC or NDTC. */
export const trailerOf = (pos: number, cars: Cars = 16) => {
  const first = buOf(pos) * 4 + 1;
  return [0, 1, 2, 3].map((k) => first + k).find((p) => FORMATIONS[cars][p - 1] === "DTC" || FORMATIONS[cars][p - 1] === "NDTC")!;
};

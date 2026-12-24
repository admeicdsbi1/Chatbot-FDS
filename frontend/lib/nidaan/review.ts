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
 * PLAN below gives the order: by what the app needs first, and the place on the rake to stand at.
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
  known?: string;                       // what a document already says: confirm it on the rake
  shots?: string[];                     // the photos and videos to take, in order
  shownBy?: string;                     // the title of the item whose photos can answer this one too
  priority: Priority;
  area: Area;
};
export type Priority = 1 | 2 | 3 | 4;
export type Area = "cab" | "inside" | "under" | "bogie" | "ends" | "roof";
export const AREAS: Area[] = ["cab", "inside", "under", "bogie", "ends", "roof"];

/** 3D model positions drawn without a drawing: the parts the explorer and the scenes send people to
 *  that the viewer grades "General" (from general engineering, not the reference documents). */
type Draft = Omit<ReviewItem, "priority" | "area">;
type ModelItem = Omit<Draft, "guess"> & { part?: string; pn?: string; coach?: string };
const GENERAL = "Drawn from general engineering, not from a drawing.";
/** The same walk for each underframe: the model's positions are set from these. */
const WALK = [
  "Close-up: the painted coach label and number, first, so the photos can be told apart",
  "Wide: left side, 5 or 6 square-on photos from one bogie to the other, each overlapping the last",
  "Wide: right side, the same",
  "Video: a slow walk along each side, one clip a side",
  "Close-up: the plate of every large box",
];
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
  { id: "model:underframe-dtc", kind: "model", title: "Underframe of the DTC: what hangs where", part: "VB-4.1", pn: "Underframe with centre sill", coach: "DTC",
    ask: "In what order does the equipment hang under a DTC, and on which side?",
    note: "The 3D model draws, from the gangway end to the cab: end panel, compressor with dryer, battery box, battery charger, two air reservoirs, end panel. The order and sizes are approximate.",
    shots: WALK },
  { id: "model:underframe-mc", kind: "model", title: "Underframe of an MC: what hangs where", part: "VB-4.1", pn: "Underframe with centre sill", coach: "MC",
    ask: "In what order does the equipment hang under an MC, and on which side? Do the MCs of one basic unit differ?",
    note: "The 3D model draws, from the electrical cabinet end to the other end: line reactor, end panel, traction converter with its cooler, brake resistor with its fan and the 415 V changeover box, middle panel, two air reservoirs, water tank, end panel. The order is approximate.",
    shots: WALK },
  { id: "model:underframe-tc", kind: "model", title: "Underframe of the TC: what hangs where", part: "VB-4.1", pn: "Underframe with centre sill", coach: "TC",
    ask: "In what order does the equipment hang under a TC, and on which side?",
    note: "The 3D model draws, from the electrical cabinet end to the other end: end panel, transformer with its cooler and conservator, middle panel, auxiliary converter, two air reservoirs, end panel. The order is approximate.",
    shots: [...WALK, "Close-up: the transformer's oil level gauge, silica gel breather, oil pump and cooler"] },
  { id: "model:pb-manual-release", kind: "model", title: "Parking brake: manual release handles", part: "VB-5.7", pn: "Compact brake caliper units", coach: "TC",
    ask: "Where on each axle is the parking brake released by hand, and from which side is it reached?",
    known: "ICF's procedure of 22 Jun 2026 releases it at 4 axles (4 places) of the coach; the towing procedure Rev-01 has a handle to pull on each axle.",
    note: "The 3D model does not draw the handles.",
    shots: ["Wide: one bogie from the side, with the handle or cable in view", "Close-up: the handle and its cable", "Wide: the same bogie from the other side, to show whether it can be reached from there"] },
  { id: "model:air-spring-fittings", kind: "model", title: "Air spring: test point, levelling valve and rod", part: "VB-5.25", pn: "Air-spring levelling valve", coach: "TC",
    ask: "Where are the air spring's test point, levelling valve and rod, and how far do they stick out?",
    note: `For the case of 22499, where ballast broke a test point. ${GENERAL}`,
    shots: ["Wide: the whole air spring with the bogie frame around it", "Close-up: the test point, with a hand or a scale beside it", "Close-up: the levelling valve with its rod, both ends of the rod in view", "Note: the test point's thread size, if you know it"] },
  { id: "model:battery-disconnector", kind: "model", title: "Battery disconnector (BD) switch", part: "VB-4.11", pn: "Battery box (110 V DC)", coach: "DTC",
    ask: "Where exactly is the battery disconnector: which side of the coach, and how far from the battery box?",
    known: "ICF's towing procedure Rev-01 puts it beside the battery box, on DTCs and NDTCs.",
    note: "The 3D model does not draw it. The towing case needs it.",
    shots: ["Wide: the battery box with the disconnector in view", "Close-up: the disconnector with its window and plate"] },
  { id: "model:aux-compressor", kind: "model", title: "Auxiliary compressor (raises the pantograph)", part: "VB-1.6", pn: "Pantograph (25 kV current collector)", coach: "TC",
    ask: "Where is the auxiliary compressor, and what does its plate say?",
    note: "The shop schedules list one with its own dryer; the 3D model does not draw it.",
    shots: ["Wide: where it sits, with the nearest large equipment in view", "Close-up: its plate"] },
  { id: "model:plug-door", kind: "model", title: "Plug door: operator, control unit and emergency handles", part: "VB-2.23", pn: "Plug-door operator and lock", coach: "TC",
    ask: "Where are the door control unit (DCU), the isolating lock, and the inside and outside emergency handles?",
    note: "The plug door has the most faults of any equipment in the practice tables (23) and three driver-display procedures.",
    shots: ["Wide: one door from inside, closed, with everything around it", "Close-up: the operator above the door with its cover open, if maintenance has it open", "Close-up: the isolating lock and the inside emergency handle", "Close-up: the outside emergency handle and the step", "Video: the door opening and closing once"] },
  { id: "model:saloon-door", kind: "model", title: "Saloon sliding door: sensor, drive and controller", part: "VB-3.6", pn: "Vestibule partition with touch-free sliding door", coach: "TC",
    ask: "Where are the sliding door's sensor, drive, controller and switch?",
    note: "The practice tables have 22 faults for this door.",
    shots: ["Wide: the partition and door from the saloon", "Close-up: the drive with its cover open, if maintenance has it open", "Close-up: the sensor and the switch"] },
  { id: "model:axle-temp-strips", kind: "model", title: "Axle box: temperature strip and probe", part: "VB-5.31", pn: "Axle-bearing temperature probes", coach: "TC",
    ask: "Do the axle boxes carry temperature strips or probes, and where on the box?",
    note: `For the hot axle case. ${GENERAL}`,
    shots: ["Wide: one axle box from the side", "Close-up: the strip or probe, readable", "Close-up: the end cover of each axle box type on the bogie (plain, speed sensor, earthing)"] },
  { id: "model:toilet-tank", kind: "model", title: "Bio-toilet tank and toilets: which end", part: "VB-4.16", pn: "Bio-vacuum toilet retention tank", coach: "TC",
    ask: "At which end of the coach are the toilets, and is the tank under them?",
    note: "The 3D model draws the tank at the opposite end from the toilets, which is probably wrong.",
    shots: ["Wide: the tank from the side of the coach, with the nearest bogie in view", "Close-up: the tank's plate and valves"] },
  { id: "model:saloon-safety", kind: "model", title: "Alarm unit, fire extinguishers and emergency window", part: "VB-3.23", pn: "Passenger emergency alarm unit", coach: "TC",
    ask: "How many alarm units, extinguishers and emergency windows does a coach have, and where?",
    note: `Counts and places in the 3D model are typical ones. ${GENERAL}`,
    shots: ["Video: a slow walk through one coach from end to end", "Close-up: one alarm unit, one extinguisher and one emergency window with its hammer"] },
];

/** Photos of the real train the explorer and the scenes would use: panels the remaining procedures are
 *  worked on, and the desk and display the scenes redraw. */
const PHOTO: ModelItem[] = [
  { id: "photo:rake-identity", kind: "photo", title: "This rake: coach labels, numbers and brake make",
    ask: "What is painted on each of the 8 coaches, front to rear, and is the brake system Knorr-Bremse or Faiveley?",
    known: "Expected on an 8-car rake: C1 C2 E1 C3 C4 C5 C6 C7, with C1 and C7 as DTC, E1 and C5 as TC, and the rest MC.",
    note: "Take this first. Knorr and Faiveley rakes have different panels and cocks, so every brake photo depends on it. Put the rake number, make and builder's year in the note.",
    shots: ["Close-up: the label and six-digit number of each coach, C1 to C7 in order", "Close-up: the maker's plate on a brake panel", "Close-up: the builder's plate"] },
  { id: "photo:crw-panel", kind: "photo", title: "CRW panel: whole, and each switch",
    ask: "Photograph the whole CRW panel square-on so every switch and MCB plate can be read; then close-ups of the CAB SELECTOR, TRACTION SELECTION and BAL ISO switches and the CCU MCB (061-F02).",
    known: "The CRW panel sheet shows six rows of switches, with BAL ISO and CAB SELECTOR in the top row, START ALL MAC in the fifth and PB ISO in the last. Check that this rake's panel is the same.",
    note: "The procedures still without a scene are worked on this panel (SMI pp. 78–90).",
    shots: ["Wide: the cab's rear wall from the desk, so it shows which side the panel is on", "Wide: the whole panel square-on, every label readable", "Close-up: each row of switches", "Close-up: the MCB rows, with their numbers"] },
  { id: "photo:shunting-panel", kind: "photo", title: "Shunting operation panel on the driver desk", part: "VB-3.11", pn: "Driver's cab: desk, displays and seat", coach: "DTC",
    ask: "Photograph the shunting operation panel square-on so each switch and push button can be read: Mode Selector, Direction selection, TE/BE switch (33 / 67 / 100 %), Drive and Brake push buttons, Speed limit push button.",
    note: "For shunting through the redundant master controller (SMI pp. 87–88).",
    shots: ["Wide: the desk with the shunting panel in view", "Close-up: the panel square-on, every label readable"] },
  { id: "photo:driver-desk", kind: "photo", title: "Driver desk, whole", part: "VB-3.11", pn: "Driver's cab: desk, displays and seat", coach: "DTC",
    ask: "Photograph the whole driver desk from the driver's seat; then close-ups of the lamp panel (MIN 1 BRK APPLIED, Min1 AS FAILED and the rest), the master controller and the auto brake handle.",
    note: "Every scene's cab steps show the desk of the 3D model; a real photo lets them match the train.",
    shots: ["Wide: the whole desk from the driver's seat", "Wide: the desk from the left and from the right", "Close-up: the lamp panel", "Close-up: the master controller, direction switch and cab key", "Close-up: the auto brake handle and the emergency push button"] },
  { id: "photo:ddu-screens", kind: "photo", title: "Driver display (DDU) screens", part: "VB-3.11", pn: "Driver's cab: desk, displays and seat", coach: "DTC",
    ask: "Photograph the DDU square-on: the main screen with its legend buttons at the bottom right, and one legend's help screen.",
    note: "The scenes redraw the DDU from the SMI's screen prints; a real photo lets the redraw match the train. Only look at the maintenance menus: select no override.",
    shots: ["Close-up: the main screen", "Close-up: the screen of one basic unit", "Close-up: the legend's help screens", "Close-up: Maint. Mode, then Train Settings: the menu lists only"] },
  { id: "photo:pneumatic-panels", kind: "photo", title: "Pneumatic panels, end and middle", part: "VB-4.5", pn: "End pneumatic panels and middle pneumatic panel", coach: "TC",
    ask: "Photograph each pneumatic panel (end and middle) square-on so every cock and its plate can be read, on one coach of each type if they differ.",
    known: "On Knorr-Bremse rakes ICF puts the parking brake release cock in panel B01 of the middle skid (letter of 22 Jun 2026) and the two EP brake cocks in B02 (towing procedure Rev-01). Faiveley rakes have a different panel.",
    note: "The scenes' EP, BP, MR and parking-brake isolation cocks are on these panels; the SMI does not say which is on which. Good photos here answer several questions below.",
    shots: ["Wide: the middle skid from the coach side, with a bogie in view to show how far along it is", "Close-up: the skid with its covers on, every panel label readable (B01, B02 and the rest)", "Close-up: B01 open, square-on", "Close-up: B02 open, square-on", "Close-up: each end panel, open if maintenance has it open", "Repeat on one DTC, one MC and one TC if they differ"] },
  { id: "photo:electrical-cabinet", kind: "photo", title: "Saloon electrical cabinet", part: "VB-3.9", pn: "Electrical control cabinet (GA: electrical panel)", coach: "TC",
    ask: "Photograph the saloon electrical cabinet open, square-on so every MCB number and label can be read, on one coach of each type if they differ.",
    note: "The MCBs the scenes name (EBL, EOL, parking brake) are here; the SMI does not give their numbers.",
    shots: ["Wide: the coach end with the cabinet in view", "Close-up: the MCB rows square-on, every number and label readable, on one DTC, one MC and one TC", "Close-up: the list inside the cabinet door, if there is one"] },
  { id: "photo:motor-bogie", kind: "photo", title: "Motor bogie, whole", part: "VB-5.1", pn: "Bolsterless welded bogie frame", coach: "MC",
    ask: "Photograph one motor bogie of an MC from the side, the end and underneath.",
    note: "The bogie in the 3D model is drawn to be plausible, not from a drawing.",
    shots: ["Wide: square-on from the side, whole bogie", "Wide: from the coach end", "Wide: from the pit, showing motors and gear cases", "Close-up: a brake caliper with its cylinder", "Video: a slow walk past the bogie"] },
  { id: "photo:trailer-bogie", kind: "photo", title: "Trailer bogie, whole", part: "VB-5.1", pn: "Bolsterless welded bogie frame", coach: "TC",
    ask: "Photograph one trailer bogie of a TC or DTC from the side, the end and underneath.",
    note: "The bogie in the 3D model is drawn to be plausible, not from a drawing.",
    shots: ["Wide: square-on from the side, whole bogie", "Wide: from the pit, showing the brake discs", "Close-up: the pipes and hoses to the calipers", "Close-up: anything on the DTC's leading bogie that other bogies do not have"] },
  { id: "photo:front-coupler", kind: "photo", title: "Front coupler and hoses behind the nose cone", part: "VB-2.14", pn: "Front coupler (behind the nose cone)", coach: "DTC",
    ask: "Photograph the front coupler with its BP and MR hoses and angle cocks, only if the nose cover is already off.",
    note: "For the towing case.",
    shots: ["Wide: the open nose from the front", "Close-up: the hoses and angle cocks with their plates"] },
  { id: "photo:tc-roof", kind: "photo", title: "Roof of the TC: pantograph, VCB and the rest", part: "VB-1.7", pn: "Vacuum Circuit Breaker (VCB)", coach: "TC",
    ask: "In what order do the pantograph, VCB, voltage transformer, surge arrester and earthing switch sit on the roof?",
    note: "Only from a safe place such as a foot overbridge. Go to the roof platform only with the OHE off, earthed and a permit in hand.",
    shots: ["Wide: the whole roof from above", "Close-up: each item, only from the roof platform under a permit"] },
];

/** The order of the list, by what the app needs first: 1 what staff must find during a failure, 2 where the 3D
 *  model puts the main equipment, 3 smaller fittings, 4 what an 8-car rake or a pit visit cannot show. A new item
 *  that is not here comes at the end of 3; a line whose item has dropped out is removed (the test says so). */
export const PLAN: Record<Priority, [id: string, area: Area][]> = {
  1: [
    ["photo:rake-identity", "ends"],
    ["photo:pneumatic-panels", "under"],
    ["ddu:parking-brake-stuck:7", "under"],
    ["ddu:ep-brake-stuck:3", "under"],
    ["ddu:majority-bp-drop:4", "under"],
    ["ddu:mr-pressure-low:7", "under"],
    ["model:bc-pressure-switch", "under"],
    ["ddu:train-crossed-the-suspension-fail-speed-limit:4", "under"],
    ["model:pb-manual-release", "bogie"],
    ["model:air-spring-fittings", "bogie"],
    ["photo:crw-panel", "cab"],
    ["ddu:ep-brake-stuck-detected-by-the-bc-pressure-switch:6", "cab"],
    ["ddu:parking-brake-stuck:8", "cab"],
    ["ddu:mr-pressure-low:2", "cab"],
    ["ddu:door-open:3", "cab"],
    ["photo:electrical-cabinet", "inside"],
    ["ddu:emergency-brake-loop-triggered:6", "inside"],
    ["ddu:emergency-off-loop-triggered:1", "inside"],
  ],
  2: [
    ["model:underframe-dtc", "under"],
    ["model:underframe-mc", "under"],
    ["model:underframe-tc", "under"],
    ["photo:motor-bogie", "bogie"],
    ["photo:trailer-bogie", "bogie"],
    ["model:f1-f2-couplers", "ends"],
    ["driver:f1-coupler-disconnected-while-running", "ends"],
    ["driver:f2-coupler-disconnected-while-running", "ends"],
    ["ddu:mr-pressure-low:6", "under"],
    ["model:battery-disconnector", "under"],
    ["photo:driver-desk", "cab"],
    ["photo:ddu-screens", "cab"],
    ["photo:shunting-panel", "cab"],
    ["model:plug-door", "inside"],
  ],
  3: [
    ["model:speed-sensors", "bogie"],
    ["model:earthing-unit", "bogie"],
    ["model:axle-temp-strips", "bogie"],
    ["model:aux-compressor", "under"],
    ["model:toilet-tank", "under"],
    ["model:saloon-door", "inside"],
    ["ts:monoblock-water-pump-cec", "under"],
    ["ts:pail-light-ensave", "inside"],
    ["model:saloon-safety", "inside"],
  ],
  4: [
    ["photo:front-coupler", "ends"],
    ["photo:tc-roof", "roof"],
    ["model:ndtc-compressor", "under"],
    ["model:ndtc-battery", "under"],
  ],
};
/** What a document already says about a question from the data, and the item whose photos can answer it. */
const EXTRA: Record<string, { known?: string; shownBy?: string }> = {
  "ddu:parking-brake-stuck:7": { shownBy: "photo:pneumatic-panels", known: "Knorr-Bremse: the PB release cock in panel B01 of the middle skid (ICF, 22 Jun 2026). Faiveley: the RIPB cock on the brake panel (towing procedure Rev-01)." },
  "ddu:ep-brake-stuck:3": { shownBy: "photo:pneumatic-panels", known: "Knorr-Bremse: two cocks in panel B02. Faiveley: the RIBK cock on the brake panel (both from the towing procedure Rev-01). Which cock serves which bogie is not stated." },
  "ddu:majority-bp-drop:4": { shownBy: "photo:pneumatic-panels", known: "On a DTC the towing procedure Rev-01 shows a BP isolating cock in the driver's desk, at the bottom left on the LP's side. For the other coaches it is not stated." },
  "ddu:mr-pressure-low:7": { shownBy: "photo:pneumatic-panels" },
  "ddu:train-crossed-the-suspension-fail-speed-limit:4": { shownBy: "photo:pneumatic-panels" },
  "model:bc-pressure-switch": { shownBy: "photo:pneumatic-panels" },
  "ddu:ep-brake-stuck-detected-by-the-bc-pressure-switch:6": { shownBy: "photo:crw-panel", known: "CRW means Cab Rear Wall. Still to say: which side of the wall, behind the LP or the ALP." },
  "ddu:parking-brake-stuck:8": { shownBy: "photo:crw-panel", known: "ICF's letter of 22 Jun 2026 shows PB ISO in the last row of the CRW panel of the occupied cab." },
  "ddu:mr-pressure-low:2": { shownBy: "photo:crw-panel", known: "The CRW panel sheet shows START ALL MAC, a yellow push button, in the fifth row." },
  "ddu:door-open:3": { shownBy: "photo:crw-panel", known: "The CRW panel sheet shows ADCR BYPASS in the third row." },
  "ddu:emergency-brake-loop-triggered:6": { shownBy: "photo:electrical-cabinet" },
  "ddu:emergency-off-loop-triggered:1": { shownBy: "photo:electrical-cabinet" },
  "driver:f1-coupler-disconnected-while-running": { shownBy: "model:f1-f2-couplers" },
  "driver:f2-coupler-disconnected-while-running": { shownBy: "model:f1-f2-couplers" },
  "model:ndtc-compressor": { known: "An 8-car rake has no NDTC: leave this for a 16-car or 20-car rake." },
  "model:ndtc-battery": { known: "An 8-car rake has no NDTC: leave this for a 16-car or 20-car rake." },
};
const PLACED = new Map(Object.entries(PLAN).flatMap(([p, l]) => l.map(([id, area], k) => [id, { priority: +p as Priority, area, k }] as const)));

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
  for (const m of [...MODEL, ...PHOTO]) {
    const { part, pn, coach, ...rest } = m;
    out.push({ ...rest, guess: part ? guess({ part, pn, coach }) : undefined });
  }
  const title = (id?: string) => out.find((i) => i.id === id)?.title;
  const at = (i: Draft) => PLACED.get(i.id) ?? { priority: 3 as Priority, area: "inside" as Area, k: 99 };
  return out
    .sort((a, b) => at(a).priority - at(b).priority || at(a).k - at(b).k)
    .map((i) => ({ ...i, ...EXTRA[i.id], shownBy: title(EXTRA[i.id]?.shownBy), priority: at(i).priority, area: at(i).area }));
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

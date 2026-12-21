// Fault-finding practice, built from the troubleshooting explorer's data (data/troubleshoot.json),
// i.e. the fault tables of the IRCAMTECH Troubleshooting Manual Vol-2 (2023) as written.
//
// A scenario has two questions, and every option is text from the manual:
//   1. "What can cause this fault?": the causes the manual lists for it, mixed with causes it
//      lists for other faults;
//   2. "The check finds <one of those causes>: what is the corrective action?": its correction,
//      mixed with corrections listed for other causes.
// The manual gives no check results, so the scenario only says which listed cause was found;
// it never invents an observation. A wrong option is one the manual does not list for this
// fault, and an option sharing half its words with a right answer is never used as a wrong one
// (the manual repeats causes across faults, e.g. the pantograph's "static contact force").
import type { FaultEntry } from "./cards";
import { listsCauses, type TGroup, type Troubleshoot } from "./troubleshoot";

export type Option = { text: string; right: boolean };
export type Scenario = {
  g: TGroup;
  i: number;            // the fault's row in g.rows
  causes: Option[];     // question 1 (pick every right one)
  found: FaultEntry;    // the cause the check finds, with every correction row the manual gives it
  actions: Option[];    // question 2 (one right)
};

const join = (s: string[]) => s.join(" ");
const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g) || []);
/** Whether two manual texts say nearly the same thing (half their words shared). */
export function alike(a: string, b: string) {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase();
  let n = 0;
  x.forEach((w) => { if (y.has(w)) n++; });
  return n / (x.size + y.size - n) >= 0.5;
}

/** Seeded random numbers (mulberry32), so a set can be shared by its number. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(xs: T[], r: () => number) {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** The tables a scenario can use: they list causes, and every fault has a cause and a correction. */
export const usable = (d: Troubleshoot) =>
  d.groups.filter((g) => listsCauses(g.cols)).map((g) => ({
    g, rows: g.rows.map((_, i) => i).filter((i) => g.rows[i].c.length > 0 && g.rows[i].c.every((e) => e.a.length && e.b.length)),
  })).filter((x) => x.rows.length > 0);

/** Up to n texts from the pools in order (this table first, then the others), unlike every right one. */
function wrongs(pools: string[][], right: string[], n: number, r: () => number) {
  const out: string[] = [];
  for (const pool of pools) {
    for (const t of shuffle(pool, r)) {
      if (out.length >= n) return out;
      if (!right.some((x) => alike(x, t)) && !out.some((x) => alike(x, t))) out.push(t);
    }
  }
  return out;
}

/** A fault's causes, one entry per cause: the manual gives some causes on several rows, one row per
 *  correction (the pantograph's "Inner friction of pantograph too high.", the wiper's "Blade"). */
export function causesOf(c: FaultEntry[]): FaultEntry[] {
  const out = new Map<string, FaultEntry>();
  for (const e of c) {
    const key = join(e.a);
    const had = out.get(key);
    if (had) out.set(key, { ...had, k: [...(had.k || []), ...(e.k || [])], b: [...had.b, ...e.b] });
    else out.set(key, e);
  }
  return [...out.values()];
}

export function scenario(d: Troubleshoot, g: TGroup, i: number, r: () => number): Scenario {
  const f = { ...g.rows[i], c: causesOf(g.rows[i].c) };
  const others = d.groups.filter((x) => listsCauses(x.cols) && x.id !== g.id);
  const rowsBut = (x: TGroup, skip: number) => x.rows.filter((_, j) => x !== g || j !== skip);

  const right = f.c.map((e) => join(e.a));
  const causePools = [rowsBut(g, i).flatMap((x) => x.c.map((e) => join(e.a))), others.flatMap((x) => x.rows.flatMap((y) => y.c.map((e) => join(e.a))))];
  const causes = shuffle([...right.map((text) => ({ text, right: true })),
    ...wrongs(causePools, right, 3, r).map((text) => ({ text, right: false }))], r);

  const found = f.c[Math.floor(r() * f.c.length)];
  const fix = join(found.b);
  const actionPools = [
    f.c.filter((e) => e !== found).map((e) => join(e.b)),   // the other causes of this fault first
    rowsBut(g, i).flatMap((x) => x.c.map((e) => join(e.b))),
    others.flatMap((x) => x.rows.flatMap((y) => y.c.map((e) => join(e.b)))),
  ];
  const actions = shuffle([{ text: fix, right: true },
    ...wrongs(actionPools, [fix], 3, r).map((text) => ({ text, right: false }))], r);
  return { g, i, causes, found, actions };
}

/** A practice set: n different faults, from one table or all of them. */
export function practiceSet(d: Troubleshoot, seed: number, n: number, only?: string): Scenario[] {
  const r = rng(seed);
  const pool = usable(d).filter((x) => !only || x.g.id === only).flatMap((x) => x.rows.map((i) => ({ g: x.g, i })));
  return shuffle(pool, r).slice(0, n).map(({ g, i }) => scenario(d, g, i, r));
}

/** Question 1 is right only when exactly the listed causes are picked. */
export const causesRight = (s: Scenario, picked: Set<number>) =>
  s.causes.every((o, k) => o.right === picked.has(k));

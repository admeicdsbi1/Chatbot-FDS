import raw from "@/data/troubleshoot.json";
import { CARDS } from "./cards-data";
import { usable } from "./simulator";
import type { Troubleshoot } from "./troubleshoot";
import { CAI } from "./cai-data";

/** What the landing counts, from the data files themselves (the KB's size comes from the API).
 *  Server only: it reads the card data. */
export function counts(d: Troubleshoot = raw as unknown as Troubleshoot) {
  return {
    procedures: d.enroute.items.length,
    scenes: d.enroute.items.filter((e) => e.ddu).length,
    tables: d.groups.length,
    faults: usable(d).reduce((n, x) => n + x.rows.length, 0),
    cards: Object.keys(CARDS.cards).length,
    cais: CAI.items.length,
  };
}

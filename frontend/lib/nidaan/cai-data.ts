// The CAI explainer's data, for server components only (see cards-data.ts).
import raw from "@/data/cai.json";
import type { CaiData } from "./cai";

export const CAI = raw as unknown as CaiData;

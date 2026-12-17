// build-parts.mjs — write backend/data/parts.json from the forked viewer's own
// part data, so the registry stays in sync after an upstream merge.
//
//     node frontend/scripts/build-parts.mjs
//
// data.js / data2.js are plain `const` declarations (no DOM, no THREE), so they
// are evaluated in a bare vm context. synonyms_en / synonyms_hi are hand-filled:
// they are carried over from the existing parts.json by part_id, never reset.
// Exits non-zero on a duplicate id or an id outside ^VB-[1-6]\.[0-9]{1,2}$.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const dataDir = path.join(root, "frontend", "public", "viewer", "coach");
const out = path.join(root, "backend", "data", "parts.json");
const TYPES = ["DTC", "MC", "TC", "NDTC"];

const src = ["data.js", "data2.js"].map((f) => fs.readFileSync(path.join(dataDir, f), "utf8")).join("\n");
const { COMPONENTS, onCoach } = vm.runInNewContext(`${src}\n;({ COMPONENTS, onCoach })`);

const prev = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : [];
const kept = Object.fromEntries(prev.map((p) => [p.part_id, p]));

const parts = COMPONENTS.map((c) => ({
  part_id: c.code,
  name: c.name,
  layer: c.layer,
  coach_types: TYPES.filter((t) => onCoach(c.id, t)),
  summary: c.desc,
  synonyms_en: kept[c.code]?.synonyms_en ?? [],
  synonyms_hi: kept[c.code]?.synonyms_hi ?? [],
}));

const seen = new Set();
const dups = parts.filter((p) => seen.has(p.part_id) || !seen.add(p.part_id)).map((p) => p.part_id);
const bad = parts.filter((p) => !/^VB-[1-6]\.[0-9]{1,2}$/.test(p.part_id)).map((p) => p.part_id);

fs.writeFileSync(out, JSON.stringify(parts, null, 1) + "\n");
console.log(`${parts.length} parts -> ${out}`);
for (const t of TYPES) console.log(`  ${t.padEnd(4)} ${parts.filter((p) => p.coach_types.includes(t)).length}`);
const layers = {};
parts.forEach((p) => (layers[p.layer] = (layers[p.layer] || 0) + 1));
console.log(`  per layer ${JSON.stringify(layers)}`);
console.log(`  duplicate ids: ${dups.length ? dups.join(", ") : 0}; bad ids: ${bad.length ? bad.join(", ") : 0}`);
const dropped = prev.filter((p) => !seen.has(p.part_id) && (p.synonyms_en.length || p.synonyms_hi.length));
if (dropped.length) console.log(`  WARNING synonyms on parts no longer in the viewer: ${dropped.map((p) => p.part_id).join(", ")}`);
process.exit(dups.length || bad.length ? 1 : 0);

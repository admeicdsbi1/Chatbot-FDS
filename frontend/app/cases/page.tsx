"use client";
import { useEffect, useMemo, useState } from "react";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import { Rake } from "@/components/nidaan/CaseParts";
import { listCases, listParts, useSession } from "@/lib/nidaan/api";
import { S } from "@/lib/nidaan/strings";
import type { Case, CaseSummary, Part } from "@/lib/nidaan/types";

/** Coach positions a case touches: the incident coach and every located part. */
function positionsOf(c: Case) {
  return new Set([c.incident.coach_position, ...c.parts.map((p) => p.location?.coach_position).filter(Boolean) as string[]]);
}

const FILTERS = ["system", "coachType", "severity", "depot", "part"] as const;
type Filter = (typeof FILTERS)[number];
const valueOf: Record<Filter, (c: Case) => string[]> = {
  system: (c) => [c.classification.system],
  coachType: (c) => [c.incident.coach_type],
  severity: (c) => [c.classification.severity],
  depot: (c) => [c.incident.depot],
  part: (c) => c.parts.map((p) => p.part_id),
};

export default function LibraryPage() {
  const session = useSession();
  const [cases, setCases] = useState<CaseSummary[] | null>(null);
  const [parts, setParts] = useState<Part[]>([]);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState("");
  const [pos, setPos] = useState("");
  const [f, setF] = useState<Record<Filter, string>>({ system: "", coachType: "", severity: "", depot: "", part: "" });

  useEffect(() => {
    if (!session) return;
    const part = new URLSearchParams(location.search).get("part");   // from the viewer's "Related cases"
    if (part) setF((x) => ({ ...x, part }));
    listCases().then(setCases).catch(() => setFailed(true));
    listParts().then(setParts).catch(() => {});
  }, [session]);

  const name = useMemo(() => Object.fromEntries(parts.map((p) => [p.part_id, p.name])), [parts]);
  const all = cases || [];
  const options = (k: Filter) => [...new Set(all.flatMap(({ case: c }) => valueOf[k](c)))].sort();
  const shown = all.filter(({ case: c }) =>
    FILTERS.every((k) => !f[k] || valueOf[k](c).includes(f[k]))
    && (!pos || positionsOf(c).has(pos))
    && (!q || [c.title, c.summary, c.classification.failure_mode, ...(c.tags || [])].join(" ").toLowerCase().includes(q.toLowerCase())));
  const heat: Record<string, number> = {};
  all.forEach(({ case: c }) => positionsOf(c).forEach((p) => (heat[p] = (heat[p] || 0) + 1)));
  const max = Math.max(1, ...Object.values(heat));

  return (
    <>
      <NidaanHeader session={session} />
      <main className="mx-auto max-w-[96rem] space-y-5 px-4 py-5">
        <section className="space-y-2">
          <h1 className="text-[0.95rem] font-semibold text-ink">{S.lib.rakeTitle}</h1>
          <Rake label={S.lib.rakeTitle} onPick={(p) => setPos(pos === p ? "" : p)}
            cell={(p) => ({ heat: (heat[p] || 0) / max, selected: p === pos, title: `${p}: ${S.lib.count(heat[p] || 0)}` })} />
          <p className="text-[0.72rem] text-ink-faint">{S.lib.rakeHint}</p>
        </section>

        <section className="flex flex-wrap items-end gap-2">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={S.lib.search} aria-label={S.lib.search}
            className="min-w-[14rem] flex-1 rounded-lg border border-line/20 bg-bg-sunken px-3 py-2 text-[0.85rem] text-ink outline-none focus:border-accent" />
          {FILTERS.map((k) => (
            <label key={k} className="text-[0.72rem] text-ink-faint">
              {S.lib[k]}
              <select value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} aria-label={S.lib[k]}
                className="mt-0.5 block max-w-[14rem] rounded-lg border border-line/20 bg-bg-sunken px-2 py-2 text-[0.82rem] text-ink">
                <option value="">{S.lib.all}</option>
                {options(k).map((o) => <option key={o} value={o}>{k === "part" && name[o] ? `${o} · ${name[o]}` : o}</option>)}
              </select>
            </label>
          ))}
          {(q || pos || FILTERS.some((k) => f[k])) && (
            <button type="button" onClick={() => { setQ(""); setPos(""); setF({ system: "", coachType: "", severity: "", depot: "", part: "" }); }}
              className="rounded-lg px-2.5 py-2 text-[0.8rem] text-accent hover:bg-accent/10">{S.lib.clear}</button>
          )}
        </section>

        {!cases && <p className="text-[0.85rem] text-ink-faint">{failed ? S.loadFailed : S.loading}</p>}
        {cases && (
          <>
            <p className="text-[0.8rem] text-ink-faint">{S.lib.count(shown.length)}</p>
            {shown.length === 0 && <p className="text-[0.85rem] text-ink-dim">{all.length ? S.lib.none : S.lib.empty}</p>}
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map(({ case: c, version }) => (
                <li key={c.case_id}>
                  <a href={`/cases/${encodeURIComponent(c.case_id)}`} data-case={c.case_id}
                    className="block h-full rounded-2xl border border-line/15 bg-bg-card p-4 transition hover:border-accent/50 hover:shadow-glow">
                    <p className="text-[0.72rem] text-ink-faint">{c.incident.date} · {c.incident.depot} · {c.incident.coach_position} {c.incident.coach_type} · v{version}</p>
                    <h2 className="mt-1 text-[0.95rem] font-semibold leading-snug text-ink">{c.title}</h2>
                    <div className="mt-2 flex flex-wrap gap-1 text-[0.72rem]">
                      <span className="rounded-full bg-accent/10 px-2 py-0.5 text-accent">{c.classification.system}</span>
                      <span className="rounded-full border border-accent-amber/40 px-2 py-0.5 text-accent-amber">{c.classification.severity}</span>
                    </div>
                    <p className="mt-2 text-[0.78rem] text-ink-dim">
                      <b className="text-accent-red">{S.lib.failed}: </b>
                      {c.parts.filter((p) => p.role === "failed").map((p) => `${p.part_id}${name[p.part_id] ? " " + name[p.part_id] : ""}`).join(", ") || "—"}
                    </p>
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </>
  );
}

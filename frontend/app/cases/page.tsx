"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import PageHead from "@/components/nidaan/PageHead";
import { Rake } from "@/components/nidaan/CaseParts";
import { listCases, listParts, useKept, useSession } from "@/lib/nidaan/api";
import { CARS, carsOf, isVB, labelIn, type Cars } from "@/lib/nidaan/rake";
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
  const { v: cases, failed } = useKept<CaseSummary[]>("cases", listCases, !!session);
  const { v: parts } = useKept<Part[]>("parts", listParts, !!session);
  const [q, setQ] = useState("");
  const [pos, setPos] = useState("");
  const [picked, setCars] = useState<Cars>(16);   // the rake strip's length: a position means a coach of that rake
  const [f, setF] = useState<Record<Filter, string>>({ system: "", coachType: "", severity: "", depot: "", part: "" });

  useEffect(() => {
    if (!session) return;
    const part = new URLSearchParams(location.search).get("part");   // from the viewer's "Related cases"
    if (part) setF((x) => ({ ...x, part }));
  }, [session]);

  // the next thing opened is a case, and its slowest part is the 3D view: fetch its files meanwhile (not on a
  // phone, which does not load it)
  useEffect(() => {
    if (!cases || screen.width < 900) return;
    const made = ["coach.html?ui=min", "lib/three-r128.min.js", "coach/coach.js", "coach/data.js", "coach/data2.js", "coach/coupler.js", "viewer-bridge.js"].map((f) =>
      document.head.appendChild(Object.assign(document.createElement("link"), { rel: "prefetch", href: `/viewer/${f}` })));
    return () => made.forEach((l) => l.remove());
  }, [!!cases]);   // eslint-disable-line react-hooks/exhaustive-deps

  const name = useMemo(() => Object.fromEntries((parts || []).map((p) => [p.part_id, p.name])), [parts]);
  const all = cases || [];
  // the rake strip is the Vande Bharat chair car's: Namo Bharat cases are not on it
  const lengths = CARS.filter((n) => all.some(({ case: c }) => isVB(c) && carsOf(c) === n));
  const cars = lengths.includes(picked) ? picked : lengths[0] ?? 16;
  const onStrip = (c: Case) => isVB(c) && carsOf(c) === cars;
  const options = (k: Filter) => [...new Set(all.flatMap(({ case: c }) => valueOf[k](c)))].sort();
  const shown = all.filter(({ case: c }) =>
    FILTERS.every((k) => !f[k] || valueOf[k](c).includes(f[k]))
    && (!pos || (onStrip(c) && positionsOf(c).has(pos)))
    && (!q || [c.title, c.summary, c.classification.failure_mode, ...(c.tags || [])].join(" ").toLowerCase().includes(q.toLowerCase())));
  const heat: Record<string, number> = {};
  all.forEach(({ case: c }) => onStrip(c) && positionsOf(c).forEach((p) => (heat[p] = (heat[p] || 0) + 1)));
  const max = Math.max(1, ...Object.values(heat));

  return (
    <>
      <NidaanHeader session={session} />
      <main className="mx-auto max-w-[96rem] space-y-5 px-4 py-5">
        <PageHead eyebrow={S.nav.cases} title={S.home.modules.cases.t} lead={S.home.modules.cases.d}
          stats={cases ? [{ v: cases.length, label: S.lib.published }] : undefined} />
        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <h2 className="font-mono text-[0.7rem] font-semibold uppercase tracking-[0.2em] text-glow">{S.lib.rakeTitle}</h2>
            {lengths.length > 1 && CARS.map((n) => (
              <button key={n} type="button" onClick={() => { setCars(n); setPos(""); }} aria-pressed={n === cars} data-cars={n}
                className={`rounded px-1.5 py-0.5 text-[0.72rem] ${n === cars ? "bg-accent text-white" : "border border-line/25 text-ink-dim hover:text-accent"}`}>
                {S.ddu.cars(n)}</button>
            ))}
          </div>
          <Rake label={S.lib.rakeTitle} cars={cars} onPick={(p) => setPos(pos === p ? "" : p)}
            cell={(p) => ({ heat: (heat[p] || 0) / max, selected: p === pos, title: S.lib.count(heat[p] || 0) })} />
          <p className="text-[0.72rem] text-ink-faint">{S.lib.rakeHint}</p>
        </section>

        <section className="flex flex-wrap items-end gap-2">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={S.lib.search} aria-label={S.lib.search}
            className="min-w-[14rem] flex-1 rounded-lg border border-line/20 bg-bg-sunken px-3 py-2 text-[0.85rem] text-ink outline-none focus:border-glow/70" />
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
                  <Link href={`/cases/${encodeURIComponent(c.case_id)}`} data-case={c.case_id}
                    className="block h-full rounded-2xl border border-line/10 bg-bg-card/70 p-4 transition hover:-translate-y-0.5 hover:border-glow/50 hover:shadow-glow">
                    <p className="font-mono text-[0.68rem] text-ink-faint">{c.incident.date} · {c.incident.depot} · {labelIn(c, c.incident.coach_position)} {c.incident.coach_type} · v{version}</p>
                    <h3 className="mt-1 font-display text-[1rem] font-semibold leading-snug text-ink">{c.title}</h3>
                    <div className="mt-2 flex flex-wrap gap-1 text-[0.72rem]">
                      <span className="rounded-full bg-accent/10 px-2 py-0.5 text-accent">{c.classification.system}</span>
                      <span className="rounded-full border border-accent-amber/40 px-2 py-0.5 text-accent-amber">{c.classification.severity}</span>
                      {!isVB(c) && <span className="rounded-full border border-line/25 px-2 py-0.5 text-ink-dim" data-nbrr>{S.player.namoBharat}</span>}
                    </div>
                    <p className="mt-2 text-[0.78rem] text-ink-dim">
                      <b className="text-accent-red">{S.lib.failed}: </b>
                      {c.parts.filter((p) => p.role === "failed").map((p) => `${p.part_id}${name[p.part_id] ? " " + name[p.part_id] : ""}`).join(", ") || "—"}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </>
  );
}

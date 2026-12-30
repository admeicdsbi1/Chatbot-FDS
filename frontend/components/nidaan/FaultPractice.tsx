"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, RotateCcw, Shuffle, X } from "lucide-react";
import { viewerSrc } from "@/lib/nidaan/rake";
import { S } from "@/lib/nidaan/strings";
import { entryColumns, pageUrl } from "@/lib/nidaan/cards";
import { cameraFor, type Troubleshoot } from "@/lib/nidaan/troubleshoot";
import { causesRight, practiceSet, usable, type Option } from "@/lib/nidaan/simulator";

/**
 * Fault-finding practice (see lib/nidaan/simulator.ts for how a scenario is made). The set is
 * chosen by ?set=<number>&eq=<equipment id>, so a supervisor can give trainees the same faults;
 * the embedded 3D coach turns to each fault's equipment as the explorer's does. Nothing is stored.
 */
const PER_SET = 10;
type Result = { c: boolean; a: boolean };

export default function FaultPractice({ data }: { data: Troubleshoot }) {
  const [seed, setSeed] = useState<number | null>(null);
  const [eq, setEq] = useState("");
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [checked, setChecked] = useState(false);
  const [action, setAction] = useState<number | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [ready, setReady] = useState(false);
  const [no3d, setNo3d] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const src = useRef("");   // the viewer opens on the first question's coach; later ones reach it by message
  const manual = data.docs[data.trouble_doc];
  const tables = useMemo(() => usable(data), [data]);

  function start(s: number, e: string) {
    setSeed(s); setEq(e); setIdx(0); setPicked(new Set()); setChecked(false); setAction(null); setResults([]);
    const q = new URLSearchParams({ set: String(s), ...(e ? { eq: e } : {}) });
    history.replaceState(null, "", `?${q}`);
  }
  const fresh = () => Math.floor(Math.random() * 9000) + 1000;

  useEffect(() => {   // the set a link was shared with, else a new one
    const q = new URLSearchParams(location.search);
    const s = parseInt(q.get("set") || "", 10);
    const e = q.get("eq") || "";
    start(s > 0 ? s : fresh(), tables.some((t) => t.g.id === e) ? e : "");
    const on = (ev: MessageEvent) => {
      if (ev.origin !== location.origin || ev.source !== frame.current?.contentWindow) return;
      if (ev.data?.type === "vb:ready") { setReady(true); setNo3d(!!ev.data.no3d); }
    };
    addEventListener("message", on);
    return () => removeEventListener("message", on);
  }, [tables]);

  const set = useMemo(() => (seed === null ? [] : practiceSet(data, seed, PER_SET, eq || undefined)), [data, seed, eq]);
  const s = set[idx];

  useEffect(() => {
    if (!ready || no3d || !s?.g.part) return;
    frame.current?.contentWindow?.postMessage({
      type: "vb:view", labels: "step", coach_type: s.g.coach, focus_part: s.g.part,
      camera: cameraFor(s.g), highlight: [{ part_id: s.g.part, tone: "fault" }],
    }, location.origin);
  }, [ready, no3d, s]);

  if (seed === null) return null;
  src.current ||= viewerSrc(s?.g.coach);
  const done = results.length === set.length && set.length > 0;

  function next() {
    setResults((r) => [...r, { c: causesRight(s, picked), a: s.actions[action!].right }]);
    setIdx((i) => i + 1); setPicked(new Set()); setChecked(false); setAction(null);
  }

  const btn = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[0.8rem] font-medium transition";
  const controls = (
    <div className="flex flex-wrap items-center gap-2 text-[0.8rem]">
      <label className="flex items-center gap-2 text-ink-dim">{S.sim.equipment}
        <select value={eq} onChange={(e) => start(seed, e.target.value)} aria-label={S.sim.equipment}
          className="rounded-lg border border-line/20 bg-bg-card px-2 py-1.5 text-ink">
          <option value="">{S.sim.all}</option>
          {tables.map((t) => <option key={t.g.id} value={t.g.id}>{t.g.name} ({t.rows.length})</option>)}
        </select>
      </label>
      <span className="font-mono text-ink-dim" data-set={seed} title={S.sim.setNote}>{S.sim.set(seed)}</span>
      <button type="button" onClick={() => start(fresh(), eq)} className={`${btn} border border-line/20 text-ink-dim hover:text-accent`}>
        <Shuffle size={14} aria-hidden /> {S.sim.newSet}</button>
    </div>
  );

  if (set.length === 0) return <div className="space-y-4">{controls}<p className="text-[0.85rem] text-ink-dim">{S.sim.none}</p></div>;

  if (done) {
    const got = results.reduce((n, r) => n + (r.c ? 1 : 0) + (r.a ? 1 : 0), 0);
    return (
      <div className="max-w-3xl space-y-4" data-score={got}>
        {controls}
        <div className="rounded-xl border border-accent/40 bg-accent/5 px-4 py-4">
          <p className="text-[1.4rem] font-semibold tabular-nums text-accent">{S.sim.score(got, set.length * 2)}</p>
          <p className="text-[0.78rem] text-ink-dim">{S.sim.scoreNote}</p>
        </div>
        <ol className="space-y-1.5">
          {set.map((x, k) => (
            <li key={k} className="flex items-start gap-3 rounded-xl border border-line/15 bg-bg-card px-3 py-2 text-[0.82rem]">
              <span className="w-10 shrink-0 tabular-nums text-ink-faint">{(results[k].c ? 1 : 0) + (results[k].a ? 1 : 0)}/2</span>
              <span className="flex-1 text-ink">{x.g.name}: {x.g.rows[x.i].f}</span>
              <Link href={`/troubleshoot#${x.g.id}/${x.i + 1}`} className="shrink-0 text-accent hover:underline">{S.sim.review}</Link>
            </li>
          ))}
        </ol>
        <button type="button" onClick={() => start(seed, eq)} className={`${btn} border border-accent/40 text-accent hover:bg-accent/10`}>
          <RotateCcw size={14} aria-hidden /> {S.sim.again}</button>
      </div>
    );
  }

  const f = s.g.rows[s.i];
  const page = (p: number) => {
    const href = pageUrl(manual, p);
    return href ? <a href={href} target="_blank" rel="noopener" className="text-accent hover:underline">{S.cards.page(p)}</a> : S.cards.page(p);
  };
  const causeOk = checked && causesRight(s, picked);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,34rem)]">
      <div className="min-w-0 space-y-4" data-scenario={`${s.g.id}/${s.i + 1}`}>
        {controls}
        <p className="text-[0.72rem] font-semibold uppercase tracking-wide text-accent">
          {S.sim.of(idx + 1, set.length)} · {s.g.name} · {page(f.c[0]?.p || s.g.p)}
        </p>
        <h2 className="text-[1.1rem] font-semibold leading-snug text-ink">{f.f}</h2>

        <section className="space-y-2" aria-label={S.sim.q1}>
          <p className="text-[0.85rem] font-medium text-ink">{S.sim.q1}</p>
          <ul className="space-y-1.5">
            {s.causes.map((o, k) => (
              <li key={k}>
                <label data-cause-option={o.text} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2 text-[0.82rem] leading-relaxed ${mark(checked, o, picked.has(k))}`}>
                  <input type="checkbox" checked={picked.has(k)} disabled={checked} className="mt-1 accent-[rgb(var(--accent))]"
                    onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; })} />
                  <span className="flex-1 text-ink">{o.text}</span>
                  {checked && <Verdict o={o} on={picked.has(k)} />}
                </label>
              </li>
            ))}
          </ul>
          {!checked ? (
            <button type="button" onClick={() => setChecked(true)} disabled={picked.size === 0}
              className={`${btn} bg-accent text-white disabled:opacity-40`}>{S.sim.check}</button>
          ) : <p className={`text-[0.85rem] font-semibold ${causeOk ? "text-accent-green" : "text-accent-amber"}`} data-q1={causeOk ? "right" : "wrong"}>{causeOk ? S.sim.right : S.sim.wrong}</p>}
        </section>

        {checked && (
          <section className="space-y-2" aria-label="question 2">
            <p className="text-[0.85rem] font-medium text-ink">{S.sim.q2(s.found.a.join(" "))}</p>
            <ul className="space-y-1.5">
              {s.actions.map((o, k) => (
                <li key={k}>
                  <button type="button" data-action-option={o.text} disabled={action !== null} onClick={() => setAction(k)}
                    className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left text-[0.82rem] leading-relaxed ${mark(action !== null, o, action === k)}`}>
                    <span className="flex-1 text-ink">{o.text}</span>
                    {action !== null && (o.right || action === k) && (o.right ? <Check size={16} className="shrink-0 text-accent-green" /> : <X size={16} className="shrink-0 text-accent-amber" />)}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {action !== null && (
          <section className="space-y-2" data-answer>
            <p className={`text-[0.85rem] font-semibold ${s.actions[action].right ? "text-accent-green" : "text-accent-amber"}`}>
              {s.actions[action].right ? S.sim.right : S.sim.wrong}</p>
            <p className="text-[0.75rem] font-semibold text-ink-dim">{S.sim.manualSays}</p>
            <ol className="space-y-2">
              {f.c.map((e, j) => (
                <li key={j} className={`rounded-xl border px-3 py-2.5 text-[0.82rem] leading-relaxed ${e.a.join(" ") === s.found.a.join(" ") ? "border-accent/40 bg-accent/5" : "border-line/15 bg-bg-card"}`}>
                  <p className="mb-1 flex justify-end text-[0.68rem] uppercase tracking-wide text-ink-faint">{page(e.p)}</p>
                  {entryColumns(s.g.cols, e).map(([label, steps]) => (
                    <div key={label} className="[&+&]:mt-1.5"><b className="text-ink-dim">{label}</b><p className="text-ink">{steps.join(" ")}</p></div>
                  ))}
                </li>
              ))}
            </ol>
            <button type="button" onClick={next} className={`${btn} bg-accent text-white`}>
              {idx + 1 === set.length ? S.sim.finish : S.sim.next}</button>
          </section>
        )}
      </div>

      <div className="min-w-0">
        <div className="space-y-2 lg:sticky lg:top-16">
          <iframe ref={frame} src={src.current} title="3D coach view"
            className={`h-[16rem] w-full rounded-xl border border-line/15 bg-bg-sunken sm:h-[22rem] ${no3d ? "hidden" : ""}`} />
          {s.g.part
            ? <p className="text-[0.75rem] text-ink-faint">{S.ts.shownOn}: <span className="text-ink-dim">{s.g.pn}</span> <span className="font-mono">({s.g.part} · {s.g.coach})</span>{s.g.near && <span className="ml-1.5 rounded bg-accent-amber/15 px-1 text-accent-amber">{S.ts.near}</span>}</p>
            : <p className="text-[0.75rem] text-ink-faint">{S.ts.notPlaced}</p>}
        </div>
      </div>
    </div>
  );
}

/** Border and fill of an option once it is answered: right ones green, a wrong pick amber. */
function mark(shown: boolean, o: Option, on: boolean) {
  if (!shown) return on ? "border-accent/60 bg-accent/5" : "border-line/15 bg-bg-card hover:border-line/30";
  if (o.right) return "border-accent-green/50 bg-accent-green/5";
  return on ? "border-accent-amber/60 bg-accent-amber/5" : "border-line/10 bg-bg-card opacity-60";
}

function Verdict({ o, on }: { o: Option; on: boolean }) {
  const t = o.right ? (on ? S.sim.listed : S.sim.missed) : on ? S.sim.notListed : "";
  if (!t) return null;
  return <span className={`shrink-0 text-[0.7rem] font-medium ${o.right ? "text-accent-green" : "text-accent-amber"}`}>{t}</span>;
}

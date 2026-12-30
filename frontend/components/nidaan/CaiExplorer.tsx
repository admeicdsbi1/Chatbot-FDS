"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight, Box, ChevronLeft, ChevronRight, CircleCheck, FileText, IdCard, Info, MessageSquare, Printer, Search, ShieldAlert, TriangleAlert, X,
} from "lucide-react";
import { viewerSrc } from "@/lib/nidaan/rake";
import { S } from "@/lib/nidaan/strings";
import { pageUrl, type Doc } from "@/lib/nidaan/cards";
import { caiView, catOf, dateText, matches, searchText, type Cai, type CaiData, type Fig, type Line } from "@/lib/nidaan/cai";

/**
 * The CAI explainer: the list of Coach Alteration Instructions (by area, with search and filters) beside the
 * one picked. Its main point comes first, then the reason, the place on the 3D coach, the material, the
 * steps with their pictures and the final check; every line links to its page of the CAI. The pick is kept
 * in the URL hash (#<id>).
 */
const T = S.cai;
const h2 = "text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-accent";
const card = "rounded-xl border border-line/15 bg-bg-card";
const act = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[0.78rem] font-medium transition";
const CAT_LOOK: Record<string, string> = {
  A: "border-accent-amber/50 bg-accent-amber/15 text-accent-amber", B: "border-line/25 bg-line/5 text-ink-dim", none: "border-line/25 bg-line/5 text-ink-dim",
};

function Page({ d, p }: { d?: Doc; p?: number }) {
  const href = p ? pageUrl(d, p) : undefined;
  return href ? <a href={href} target="_blank" rel="noopener" className="whitespace-nowrap text-[0.7rem] text-accent hover:underline">{S.cards.page(p!)}</a> : null;
}

export default function CaiExplorer({ data }: { data: CaiData }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [coach, setCoach] = useState("");
  const [sel, setSel] = useState<Cai | null>(null);
  const [ready, setReady] = useState(false);
  const [no3d, setNo3d] = useState(false);
  const [mounted, setMounted] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const src = useRef("");   // the viewer opens on the coach of the first pick; later picks reach it by message
  const top = useRef<HTMLDivElement>(null);

  const text = useMemo(() => new Map(data.items.map((c) => [c.id, searchText(c)])), [data]);
  const hits = data.items.filter((c) => (!cat || catOf(c) === cat) && (!coach || c.coaches.includes(coach)) && (!q.trim() || matches(text.get(c.id)!, q)));

  function choose(c: Cai | null) {   // null: back to the list, on a phone, where a pick takes its place
    setSel(c);
    history.replaceState(null, "", c ? `#${c.id}` : location.pathname);
    requestAnimationFrame(() => top.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  useEffect(() => {   // the hash a link was shared with, and later hash changes; a wide screen starts on the newest
    const fromHash = () => data.items.find((c) => c.id === decodeURIComponent(location.hash.slice(1)));
    setSel(fromHash() || (matchMedia("(min-width: 1024px)").matches ? data.items[0] : null));
    const on = () => { const c = fromHash(); if (c) setSel(c); };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, [data]);

  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === "vb:ready") { setReady(true); setNo3d(!!e.data.no3d); }
    };
    addEventListener("message", on);
    setMounted(true);   // only now add the viewer, so its vb:ready cannot arrive before we listen
    return () => removeEventListener("message", on);
  }, []);

  useEffect(() => {
    if (ready && !no3d && sel) frame.current?.contentWindow?.postMessage(caiView(sel), location.origin);
  }, [ready, no3d, sel]);

  if (mounted && sel) src.current ||= viewerSrc(sel.view.coach);
  const chip = (on: boolean) => `rounded-lg border px-2.5 py-1 text-[0.75rem] font-medium transition ${
    on ? "border-accent/60 bg-accent/10 text-accent" : "border-line/15 text-ink-dim hover:bg-line/5"}`;

  return (
    <div ref={top} className="grid scroll-mt-16 gap-5 lg:grid-cols-[minmax(17rem,23rem)_minmax(0,1fr)] print:block">
      <div className={`min-w-0 space-y-3 print:hidden ${sel ? "hidden lg:block" : ""}`} data-cai-list>
        <label className="relative block">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={T.search} aria-label={T.search}
            className="w-full rounded-xl border border-line/20 bg-bg-card py-2 pl-9 pr-9 text-[0.85rem] text-ink placeholder:text-ink-faint focus:border-accent/60 focus:outline-none" />
          {q && (
            <button type="button" onClick={() => setQ("")} aria-label={T.clear}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-faint hover:text-accent"><X size={14} /></button>
          )}
        </label>
        <div role="group" aria-label={T.category} className="flex flex-wrap gap-1.5">
          {["", "A", "B"].map((k) => (
            <button key={k} type="button" aria-pressed={cat === k} onClick={() => setCat(k)} className={chip(cat === k)}>{k ? `${k} · ${T.cat[k]}` : T.all}</button>
          ))}
        </div>
        <div role="group" aria-label={T.coach} className="flex flex-wrap gap-1.5">
          {["", "DTC", "MC", "TC", "NDTC"].map((k) => (
            <button key={k} type="button" aria-pressed={coach === k} onClick={() => setCoach(k)} className={chip(coach === k)}>{k || T.all}</button>
          ))}
        </div>
        {hits.length === 0 && <p className="text-[0.8rem] text-ink-dim">{T.none}</p>}
        {data.areas.map((a) => {
          const own = hits.filter((c) => c.area === a);
          return own.length > 0 && (
            <section key={a} className="space-y-1.5" aria-label={a}>
              <h2 className={h2}>{a}</h2>
              <ul className={`${card} space-y-0.5 p-1.5`}>
                {own.map((c) => {
                  const on = sel?.id === c.id, k = catOf(c);
                  return (
                    <li key={c.id}>
                      <button type="button" data-cai={c.id} aria-current={on ? "true" : undefined} onClick={() => choose(c)}
                        className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition ${on ? "bg-accent/10" : "hover:bg-line/5"}`}>
                        <span title={T.catLong[k]} className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded border text-[0.68rem] font-bold ${CAT_LOOK[k]}`}>{T.catShort[k]}</span>
                        <span className="min-w-0">
                          <span className={`block text-[0.82rem] leading-snug ${on ? "font-semibold text-accent" : "text-ink"}`}>{c.title}</span>
                          <span className="block font-mono text-[0.68rem] text-ink-faint">{c.no} · {c.coaches.length === 4 ? "All coaches" : c.coaches.join(", ")}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      <div className={`min-w-0 ${sel ? "" : "hidden lg:block"}`}>
        {sel ? (
          <article className="space-y-5" data-detail={sel.id}>
            <button type="button" onClick={() => choose(null)} data-back className="flex items-center gap-1 text-[0.82rem] font-medium text-accent lg:hidden print:hidden"><ChevronLeft size={15} aria-hidden /> {T.back}</button>
            <div className={`grid gap-4 lg:!mt-0 ${no3d ? "" : "xl:grid-cols-[minmax(0,1fr)_24rem]"} print:block`}>
              <Head c={sel} d={data.docs[sel.doc]} />
              <div className={`space-y-1.5 print:hidden ${no3d ? "hidden" : ""}`}>
                {mounted && <iframe ref={frame} src={src.current} title="3D coach view" className="h-[15rem] w-full rounded-xl border border-line/15 bg-bg-sunken sm:h-[20rem] xl:h-[17rem]" />}
                <p className="text-[0.75rem] text-ink-faint" data-place={sel.view.part}>
                  {T.shownOn}: <span className="text-ink-dim">{sel.view.name}</span> <span className="font-mono">({sel.view.part} · {sel.view.coach})</span>
                  {sel.view.near && <span className="ml-1.5 rounded bg-accent-amber/15 px-1 text-accent-amber">{T.nearest}</span>}
                </p>
              </div>
            </div>
            <Body key={sel.id} c={sel} data={data} onPick={choose} />
          </article>
        ) : (
          <div className="rounded-xl border border-dashed border-line/25 px-4 py-5" data-detail="none">
            <p className="text-[0.9rem] font-medium text-ink">{T.pick}</p>
            <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-dim">{T.pickNote}</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** The main point, the reason and what changes: enough for a reader who stops here. */
function Head({ c, d }: { c: Cai; d?: Doc }) {
  const k = catOf(c);
  return (
    <header className="min-w-0 space-y-3">
      <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[0.72rem] text-ink-faint">
        <b className="text-ink-dim">CAI {c.no}</b><span>{dateText(c.date)}</span>
        <span className={`rounded border px-1.5 py-0.5 font-sans font-semibold ${CAT_LOOK[k]}`} data-cat={k}>{T.catLong[k]}</span>
      </p>
      <h2 className="font-display text-[1.35rem] font-semibold leading-tight text-ink">{c.title}</h2>
      <div className="rounded-xl border-l-4 border-accent bg-accent/10 px-4 py-3" data-crux>
        <p className={h2}>{T.crux}</p>
        <p className="mt-1 text-[1rem] font-medium leading-relaxed text-ink">{c.crux}</p>
      </div>
      <p className="text-[0.88rem] leading-relaxed text-ink"><b className="text-ink-dim">{T.why}:</b> {c.why} <Page d={d} p={1} /></p>
      <div className="grid items-stretch gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <p className={`${card} px-3 py-2 text-[0.83rem] leading-relaxed text-ink`}><b className="block text-[0.7rem] uppercase tracking-wide text-ink-faint">{T.before}</b>{c.before}</p>
        <ArrowRight size={18} aria-hidden className="hidden self-center text-accent sm:block" />
        <p className="rounded-xl border border-india-green/40 bg-india-green/10 px-3 py-2 text-[0.83rem] leading-relaxed text-ink"><b className="block text-[0.7rem] uppercase tracking-wide text-accent-green">{T.after}</b>{c.after}</p>
      </div>
      <dl className="grid gap-x-4 gap-y-1 text-[0.82rem] sm:grid-cols-[auto_minmax(0,1fr)]">
        <dt className="font-semibold text-ink-dim">{T.appliesTo}</dt><dd className="text-ink">{c.applies}</dd>
        <dt className="font-semibold text-ink-dim">{T.when}</dt><dd className="text-ink">{c.when}</dd>
      </dl>
    </header>
  );
}

function Body({ c, data, onPick }: { c: Cai; data: CaiData; onPick: (c: Cai) => void }) {
  const d = data.docs[c.doc];
  const [big, setBig] = useState<Fig | null>(null);
  const [sheet, setSheet] = useState(false);   // printing: every picture is put in place first
  const root = useRef<HTMLDivElement>(null);
  const used = new Set([...c.steps, ...(c.variants || [])].map((x) => x.fig));
  const more = c.figs.filter((_, i) => !used.has(i));

  useEffect(() => {
    if (!sheet) return;
    let left = false;
    const imgs = [...(root.current?.querySelectorAll<HTMLImageElement>("img[data-sheet]") || [])];
    Promise.all(imgs.map((i) => i.complete || new Promise((ok) => { i.onload = i.onerror = ok; }))).then(() => { if (!left) { window.print(); setSheet(false); } });
    return () => { left = true; };
  }, [sheet]);

  return (
    <div ref={root} className="space-y-5">
      <nav aria-label={S.cards.actions} className="flex flex-wrap gap-2 print:hidden">
        <a href={d?.u} target="_blank" rel="noopener" className={`${act} bg-accent text-bg-panel hover:opacity-90`} data-open-cai><FileText size={14} aria-hidden /> {T.open}</a>
        <button type="button" onClick={() => setSheet(true)} disabled={sheet} className={`${act} border border-line/20 text-ink-dim hover:text-accent`}><Printer size={14} aria-hidden /> {sheet ? T.preparing : T.print}</button>
        <Link href={"/ask?ask=" + encodeURIComponent(`Vande Bharat CAI ${c.no}, ${c.title}: what does it ask for and how is it done?`)}
          className={`${act} border border-accent/40 text-accent hover:bg-accent/10`}><MessageSquare size={14} aria-hidden /> {T.ask}</Link>
        <a href={`/viewer/coach.html?coach=${encodeURIComponent(c.view.coach)}&part=${encodeURIComponent(c.view.part)}`} target="_blank" rel="noopener"
          className={`${act} border border-line/20 text-ink-dim hover:text-accent`}><Box size={14} aria-hidden /> {S.ts.open3d}</a>
        {c.view.card && !c.view.near && <Link href={`/parts/${encodeURIComponent(c.view.part)}`} className={`${act} border border-line/20 text-ink-dim hover:text-accent`}><IdCard size={14} aria-hidden /> {S.ts.card}</Link>}
      </nav>

      {c.notes?.map((n, i) => (
        <p key={i} data-note={n.k} className={`flex gap-2.5 rounded-xl border px-3 py-2 text-[0.82rem] leading-relaxed text-ink ${n.k === "differs" ? "border-accent-amber/40 bg-accent-amber/10" : "border-line/20 bg-line/5"}`}>
          {n.k === "differs" ? <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-accent-amber" /> : <Info size={16} aria-hidden className="mt-0.5 shrink-0 text-ink-faint" />}
          <span><b>{n.k === "differs" ? T.differs : T.ours}:</b> {n.t} <Page d={d} p={n.p} /></span>
        </p>
      ))}

      {(c.material || c.tools) && (
        <section className="space-y-2">
          <h3 className={h2}>{T.material}</h3>
          {c.material && (
            <table className={`${card} w-full border-separate border-spacing-0 text-left text-[0.82rem]`} data-material>
              <thead className="sr-only"><tr><th>{T.item}</th><th>{T.qty}</th><th>{T.page}</th></tr></thead>
              <tbody>
                {c.material.map((m, i) => (
                  <tr key={i} className="align-top [&:not(:first-child)>td]:border-t [&>td]:border-line/10">
                    <td className="px-3 py-1.5 leading-relaxed text-ink">{m.t}</td>
                    <td className="w-28 px-2 py-1.5 font-medium text-ink sm:w-40">{m.q}</td>
                    <td className="w-12 px-2 py-1.5 text-right print:hidden"><Page d={d} p={m.p} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {c.tools && <p className="text-[0.82rem] leading-relaxed text-ink"><b className="text-ink-dim">{T.tools}:</b> {c.tools.join(", ")}</p>}
        </section>
      )}

      {c.safety && (
        <section className="rounded-xl border border-accent-red/40 bg-accent-red/10 px-4 py-3" data-safety>
          <h3 className="flex items-center gap-1.5 text-[0.8rem] font-semibold text-ink"><ShieldAlert size={16} aria-hidden className="text-accent-red" /> {T.safety}</h3>
          <Lines lines={c.safety} d={d} />
        </section>
      )}

      <Steps c={c} d={d} onBig={setBig} sheet={sheet} />

      {c.variants && (
        <section className="space-y-2" data-variants>
          <h3 className={h2}>{T.variants}</h3>
          <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {c.variants.map((v) => (
              <li key={v.t} className={`${card} break-inside-avoid space-y-1.5 p-3`}>
                <p className="flex items-baseline justify-between gap-2"><b className="text-[0.88rem] text-ink">{v.t}</b><Page d={d} p={v.p} /></p>
                <p className="text-[0.82rem] leading-relaxed text-ink">{v.how}</p>
                {v.fig != null && <Picture f={c.figs[v.fig]} onBig={setBig} className="max-h-32" sheet={sheet} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      {c.check && (
        <section className="rounded-xl border border-india-green/40 bg-india-green/10 px-4 py-3" data-check>
          <h3 className="flex items-center gap-1.5 text-[0.8rem] font-semibold text-ink"><CircleCheck size={16} aria-hidden className="text-accent-green" /> {T.check}</h3>
          <Lines lines={c.check} d={d} />
        </section>
      )}

      {more.length > 0 && (
        <section className="space-y-2" data-more-pictures>
          <h3 className={h2}>{T.morePictures}</h3>
          <ul className="grid gap-3 sm:grid-cols-2">
            {more.map((f) => <li key={f.src} className="break-inside-avoid"><Picture f={f} onBig={setBig} caption className="max-h-56" sheet={sheet} d={d} /></li>)}
          </ul>
        </section>
      )}

      <footer className="space-y-2 border-t border-line/10 pt-3 text-[0.78rem] text-ink-dim">
        {c.drawings && <p><b>{T.drawings}:</b> <span className="font-mono text-[0.74rem]">{c.drawings.join(" · ")}</span></p>}
        {c.related && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 print:hidden"><b>{T.related}:</b>
            {c.related.map((id) => { const r = data.items.find((x) => x.id === id); return r && (
              <button key={id} type="button" data-related={id} onClick={() => onPick(r)} className="text-left text-accent hover:underline">{r.no} {r.title}</button>); })}
          </p>
        )}
        <p className="text-[0.72rem] text-ink-faint">{d?.t}. {T.source}</p>
      </footer>

      {big && <Big f={big} d={d} onClose={() => setBig(null)} />}
    </div>
  );
}

function Lines({ lines, d }: { lines: Line[]; d?: Doc }) {
  return (
    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[0.84rem] leading-relaxed text-ink marker:text-ink-faint">
      {lines.map((x, i) => (
        <li key={i}>{x.t} {x.k === "reading" ? <span className="whitespace-nowrap text-[0.7rem] text-ink-faint">({T.reading})</span> : <Page d={d} p={x.p} />}</li>
      ))}
    </ul>
  );
}

/** The steps, all in view, with the picture of the one picked beside them (below it on a phone). */
function Steps({ c, d, onBig, sheet }: { c: Cai; d?: Doc; onBig: (f: Fig) => void; sheet: boolean }) {
  const [i, setI] = useState(0);
  const n = c.steps.length, step = c.steps[i];
  const fig = step.fig != null ? c.figs[step.fig] : null;
  const pics = c.steps.some((s) => s.fig != null);
  const move = "flex items-center gap-1 rounded-lg border border-line/20 px-3 py-1.5 text-[0.8rem] text-ink disabled:opacity-40";
  return (
    <section className="space-y-2" data-steps>
      <h3 className={h2}>{T.steps}</h3>
      <div className={pics ? "grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,26rem)] print:block" : ""}>
        <ol className="space-y-1.5">
          {c.steps.map((s, k) => {
            const on = pics && k === i;
            return (
              <li key={k} className="break-inside-avoid">
                <div className={`flex items-start gap-3 rounded-xl border px-3 py-2 transition ${on ? "border-accent/50 bg-accent/10 print:border-line/15 print:bg-transparent" : "border-line/15 bg-bg-card"}`}>
                  <button type="button" data-step={k + 1} aria-current={on ? "step" : undefined} disabled={!pics} onClick={() => setI(k)} className="flex min-w-0 flex-1 items-start gap-3 text-left">
                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[0.75rem] font-bold ${on ? "bg-accent text-bg-panel" : "bg-line/10 text-ink-dim"}`}>{k + 1}</span>
                    <span className="pt-0.5 text-[0.88rem] leading-relaxed text-ink">{s.t}</span>
                  </button>
                  <span className="pt-0.5 print:hidden"><Page d={d} p={s.p} /></span>
                </div>
                {on && s.fig != null && <div className="mt-1.5 lg:hidden print:hidden"><Picture f={c.figs[s.fig]} onBig={onBig} caption d={d} className="max-h-72" /></div>}
                {sheet && s.fig != null && <div className="hidden py-1 pl-9 print:block"><Picture f={c.figs[s.fig]} onBig={onBig} className="max-h-48" sheet /></div>}
              </li>
            );
          })}
        </ol>
        {pics && (
          <div className="hidden self-start lg:sticky lg:top-16 lg:block print:hidden" data-step-picture>
            <div className={`${card} space-y-2 p-3`}>
              {fig ? <Picture f={fig} onBig={onBig} caption d={d} className="max-h-[22rem]" />
                : <p className="grid h-40 place-items-center rounded-lg bg-bg-sunken px-4 text-center text-[0.8rem] text-ink-faint">{T.noPicture}</p>}
              <div className="flex items-center justify-between">
                <button type="button" disabled={i === 0} onClick={() => setI(i - 1)} className={move}><ChevronLeft size={14} aria-hidden /> {T.prev}</button>
                <span className="text-[0.75rem] text-ink-faint">{T.step(i + 1, n)}</span>
                <button type="button" disabled={i === n - 1} onClick={() => setI(i + 1)} className={move}>{T.next} <ChevronRight size={14} aria-hidden /></button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function Picture({ f, onBig, caption, className = "", d, sheet }: {
  f: Fig; onBig: (f: Fig) => void; caption?: boolean; className?: string; d?: Doc; sheet?: boolean;
}) {
  return (
    <figure className="space-y-1">
      <button type="button" onClick={() => onBig(f)} aria-label={`${T.enlarge}: ${f.cap}`} className="block w-full overflow-hidden rounded-lg bg-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={f.src} width={f.w} height={f.h} alt={f.cap} loading={sheet ? "eager" : "lazy"} decoding="async" {...(sheet ? { "data-sheet": "" } : {})}
          className={`mx-auto h-auto w-auto max-w-full object-contain ${className}`} />
      </button>
      {caption && <figcaption className="text-[0.75rem] text-ink-dim">{f.cap} <Page d={d} p={f.p} /></figcaption>}
    </figure>
  );
}

function Big({ f, d, onClose }: { f: Fig; d?: Doc; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    <dialog ref={box} onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current?.close(); }} aria-label={f.cap}
      className="max-h-[94vh] w-fit max-w-[94vw] rounded-xl border border-line/20 bg-bg-panel p-3 text-ink backdrop:bg-black/70">
      <div className="mb-2 flex items-center justify-between gap-4">
        <p className="text-[0.85rem]">{f.cap} <Page d={d} p={f.p} /></p>
        <button type="button" onClick={() => box.current?.close()} aria-label={T.close} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-dim hover:text-accent"><X size={18} aria-hidden /></button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={f.src} width={f.w} height={f.h} alt={f.cap} className="mx-auto h-auto max-h-[80vh] w-auto max-w-full rounded-lg bg-white" />
    </dialog>
  );
}

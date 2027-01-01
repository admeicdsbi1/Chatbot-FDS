"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Box, ChevronRight, FileText, GraduationCap, IdCard, MessageSquare, Search, X } from "lucide-react";
import { viewerSrc } from "@/lib/nidaan/rake";
import { railDate } from "@/lib/dates";
import { S } from "@/lib/nidaan/strings";
import DriverScene from "./DriverScene";
import { entryColumns, pageUrl, type Doc, type Fault } from "@/lib/nidaan/cards";
import { cameraFor, listsCauses, viewerHref, type Place, type TGroup, type TProc, type Troubleshoot } from "@/lib/nidaan/troubleshoot";

/**
 * Symptom -> causes -> checks, beside the 3D coach. The list holds the fault tables of the
 * troubleshooting manual (grouped by equipment) and the driver-display fault procedures;
 * picking one turns the embedded viewer to its part (postMessage `vb:view`, as the case
 * player does) and lists each cause under the table's own column headings with its page.
 * The selection is kept in the URL hash (#<equipment>/<n> or #driver/<procedure>).
 */
type Sel = { g: TGroup; i: number } | { e: TProc } | null;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ");
const faultText = (f: Fault) => norm([f.f, ...f.c.flatMap((e) => [...e.a, ...(e.k || []), ...e.b])].join(" "));

function DocLink({ d, p, className, children }: { d?: Doc; p: number; className?: string; children: React.ReactNode }) {
  const href = pageUrl(d, p);
  return href ? <a href={href} target="_blank" rel="noopener" className={className ?? "text-accent hover:underline"}>{children}</a> : <>{children}</>;
}

export default function TroubleshootExplorer({ data }: { data: Troubleshoot }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Sel>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [ready, setReady] = useState(false);
  const [no3d, setNo3d] = useState(false);
  const [mounted, setMounted] = useState(false);
  // a driver-display scene drives the viewer itself while it is shown; Present fills the screen
  const [sceneView, setSceneView] = useState<Record<string, unknown> | null>(null);
  const [presenting, setPresenting] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const src = useRef("");   // the viewer opens on the coach of the link followed; later picks reach it by message
  const detail = useRef<HTMLDivElement>(null);
  const manual = data.docs[data.trouble_doc];
  const smi = data.docs[data.enroute.d];

  // search over each fault with its causes and steps, and over the equipment name
  const text = useMemo(() => new Map(data.groups.map((g) => [g.id, g.rows.map(faultText)])), [data]);
  const needle = norm(q.trim());
  const groups = data.groups.map((g) => {
    const all = g.rows.map((_, i) => i);
    if (!needle) return { g, hits: all };
    if (norm(g.name).includes(needle)) return { g, hits: all };
    return { g, hits: all.filter((i) => text.get(g.id)![i].includes(needle)) };
  }).filter((x) => x.hits.length > 0);
  const procs = data.enroute.items.filter((e) => !needle || norm(e.t).includes(needle));

  function choose(s: Sel, scroll = true) {
    setSel(s);
    setPresenting(false);
    const h = !s ? "" : "g" in s ? `#${s.g.id}/${s.i + 1}` : `#driver/${s.e.id}`;
    history.replaceState(null, "", h || location.pathname);
    if (s && "g" in s) setOpen((o) => new Set(o).add(s.g.id));
    // on a phone the detail sits above the list
    if (scroll && s && matchMedia("(max-width: 1023px)").matches) detail.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  useEffect(() => {   // the hash a link was shared with, and later hash changes
    const fromHash = () => {
      const [a, b] = decodeURIComponent(location.hash.slice(1)).split("/");
      if (a === "driver") {
        const e = data.enroute.items.find((x) => x.id === b);
        if (e) choose({ e }, false);
      } else if (a) {
        const g = data.groups.find((x) => x.id === a);
        const i = (parseInt(b, 10) || 0) - 1;
        if (g && i >= 0 && i < g.rows.length) choose({ g, i }, false);
        else if (g) setOpen((o) => new Set(o).add(g.id));
      }
    };
    fromHash();
    addEventListener("hashchange", fromHash);
    return () => removeEventListener("hashchange", fromHash);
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

  const place: Place | null = sel ? ("g" in sel ? sel.g : sel.e) : null;
  useEffect(() => {
    if (!ready || no3d) return;
    if (sceneView) { frame.current?.contentWindow?.postMessage(sceneView, location.origin); return; }
    if (!place?.part) return;
    frame.current?.contentWindow?.postMessage({
      type: "vb:view", labels: "step", coach_type: place.coach, focus_part: place.part,
      camera: cameraFor(place), highlight: [{ part_id: place.part, tone: "fault" }],
    }, location.origin);
  }, [ready, no3d, place, sceneView]);

  useEffect(() => {   // Present: full screen where the browser allows it, else a fixed overlay; Esc leaves
    const el = stage.current;
    if (!presenting || !el) return;
    if (!document.fullscreenElement) el.requestFullscreen?.().catch(() => {});
    const left = () => { if (!document.fullscreenElement) setPresenting(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setPresenting(false); };
    document.addEventListener("fullscreenchange", left);
    addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("fullscreenchange", left);
      removeEventListener("keydown", esc);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [presenting]);

  if (mounted) src.current ||= viewerSrc(place?.coach);
  const chip = "rounded-lg px-2.5 py-1.5 text-left text-[0.8rem] leading-snug transition";
  const h2 = "text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-accent";

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(18rem,26rem)_minmax(0,1fr)]">
      <div className="order-2 min-w-0 space-y-4 lg:order-1">
        <label className="relative block">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={S.ts.search} aria-label={S.ts.search}
            className="w-full rounded-xl border border-line/20 bg-bg-card py-2 pl-9 pr-9 text-[0.85rem] text-ink placeholder:text-ink-faint focus:border-accent/60 focus:outline-none" />
          {q && (
            <button type="button" onClick={() => setQ("")} aria-label={S.ts.clear}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-faint hover:text-accent"><X size={14} /></button>
          )}
        </label>

        <section className="space-y-2" aria-label={S.ts.equipment}>
          <h2 className={h2}>{S.ts.equipment}</h2>
          <p className="text-[0.72rem] text-ink-faint">
            <DocLink d={manual} p={data.groups[0]?.p || 1}>{S.ts.equipmentFrom}</DocLink>
          </p>
          {groups.length === 0 && procs.length === 0 && <p className="text-[0.8rem] text-ink-dim">{S.ts.none(q.trim())}</p>}
          <ul className="space-y-1.5">
            {groups.map(({ g, hits }) => {
              const expanded = !!needle || open.has(g.id);
              return (
                <li key={g.id} data-group={g.id} className="rounded-xl border border-line/15 bg-bg-card">
                  <button type="button" aria-expanded={expanded}
                    onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n; })}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left">
                    <ChevronRight size={14} aria-hidden className={`shrink-0 text-ink-faint transition ${expanded ? "rotate-90" : ""}`} />
                    <span className="flex-1 text-[0.85rem] font-medium text-ink">{g.name}</span>
                    <span className="text-[0.7rem] tabular-nums text-ink-faint">{needle ? `${hits.length}/` : ""}{g.rows.length}</span>
                  </button>
                  {expanded && (
                    <ul className="space-y-0.5 border-t border-line/10 px-1.5 py-1.5">
                      {hits.map((i) => {
                        const on = !!sel && "g" in sel && sel.g.id === g.id && sel.i === i;
                        return (
                          <li key={i}>
                            <button type="button" data-fault={`${g.id}/${i + 1}`} aria-current={on ? "true" : undefined}
                              onClick={() => choose({ g, i })}
                              className={`${chip} w-full ${on ? "bg-accent/10 font-semibold text-accent" : "text-ink-dim hover:bg-line/5"}`}>
                              {g.rows[i].f}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {procs.length > 0 && (
          <section className="space-y-2" aria-label={S.ts.driver}>
            <h2 className={h2}>{S.ts.driver}</h2>
            <p className="text-[0.72rem] text-ink-faint"><DocLink d={smi} p={procs[0].p}>{S.ts.driverFrom}</DocLink></p>
            <ul className="space-y-0.5 rounded-xl border border-line/15 bg-bg-card px-1.5 py-1.5">
              {procs.map((e) => {
                const on = !!sel && "e" in sel && sel.e.id === e.id;
                return (
                  <li key={e.id}>
                    <button type="button" data-proc={e.id} aria-current={on ? "true" : undefined} onClick={() => choose({ e })}
                      className={`${chip} w-full ${on ? "bg-accent/10 font-semibold text-accent" : "text-ink-dim hover:bg-line/5"}`}>
                      {e.t}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      <div ref={detail} className="order-1 min-w-0 scroll-mt-16 lg:order-2">
        <div ref={stage} data-stage={presenting ? "present" : undefined}
          className={presenting ? "fixed inset-0 z-50 grid gap-4 bg-bg-base p-4 lg:grid-cols-[minmax(0,1fr)_30rem]" : "space-y-4 lg:sticky lg:top-16"}>
          {mounted ? (
            <iframe ref={frame} src={src.current} title="3D coach view"
              className={`w-full rounded-xl border border-line/15 bg-bg-sunken ${presenting ? "h-full min-h-[16rem]" : "h-[16rem] sm:h-[22rem]"} ${no3d ? "hidden" : sel ? "" : "hidden lg:block"}`} />
          ) : <div className="hidden h-[22rem] rounded-xl border border-line/15 bg-bg-sunken lg:block" />}
          {sel ? (
            <div className={presenting ? "min-h-0 overflow-y-auto pr-1" : ""}>
              <Detail sel={sel} manual={manual} smi={smi} onView={setSceneView} presenting={presenting} onPresent={setPresenting} />
            </div>
          ) : (
            <div className="hidden rounded-xl border border-dashed border-line/25 px-4 py-5 lg:block" data-detail="none">
              <p className="text-[0.9rem] font-medium text-ink">{S.ts.pick}</p>
              <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-dim">{S.ts.pickNote}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PlaceLine({ x }: { x: Place }) {
  if (!x.part) return <p className="text-[0.75rem] text-ink-faint">{S.ts.notPlaced}</p>;
  return (
    <p className="text-[0.75rem] text-ink-faint" data-place={x.part}>
      {S.ts.shownOn}: <span className="text-ink-dim">{x.pn}</span> <span className="font-mono">({x.part} · {x.coach})</span>
      {x.near && <span className="ml-1.5 rounded bg-accent-amber/15 px-1 text-accent-amber">{S.ts.near}</span>}
    </p>
  );
}

function Actions({ x, ask, practise }: { x: Place; ask?: string; practise?: string }) {
  const act = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[0.78rem] font-medium transition";
  return (
    <div className="flex flex-wrap gap-2">
      {practise && (
        <Link href={`/simulator?eq=${encodeURIComponent(practise)}`} className={`${act} border border-line/20 text-ink-dim hover:text-accent`} data-practise={practise}>
          <GraduationCap size={14} aria-hidden /> {S.ts.practise}</Link>
      )}
      {x.part && (
        <a href={viewerHref(x)} target="_blank" rel="noopener" className={`${act} border border-line/20 text-ink-dim hover:text-accent`}>
          <Box size={14} aria-hidden /> {S.ts.open3d}</a>
      )}
      {x.card && (
        <Link href={`/parts/${encodeURIComponent(x.part!)}`} className={`${act} border border-line/20 text-ink-dim hover:text-accent`} data-card-link={x.part}>
          <IdCard size={14} aria-hidden /> {S.ts.card}</Link>
      )}
      {ask && (
        <Link href={"/ask?ask=" + encodeURIComponent(ask)} className={`${act} border border-accent/40 text-accent hover:bg-accent/10`}>
          <MessageSquare size={14} aria-hidden /> {S.ts.ask}</Link>
      )}
    </div>
  );
}

function Detail({ sel, manual, smi, onView, presenting, onPresent }: {
  sel: NonNullable<Sel>; manual?: Doc; smi?: Doc;
  onView: (v: Record<string, unknown> | null) => void; presenting: boolean; onPresent: (on: boolean) => void;
}) {
  if ("e" in sel) {
    const e = sel.e;
    return (
      <div className="space-y-3" data-detail={`driver/${e.id}`} aria-live="polite">
        <p className="text-[0.72rem] font-semibold uppercase tracking-wide text-accent">{S.ts.driver}</p>
        <h2 className="text-[1.1rem] font-semibold leading-snug text-ink">{e.t}</h2>
        {e.ddu
          ? <DriverScene key={e.id} id={e.id} s={e.ddu} smi={smi} onView={onView} presenting={presenting} onPresent={onPresent} />
          : <PlaceLine x={e} />}
        <DocLink d={smi} p={e.p} className="flex items-center gap-3 rounded-xl border border-accent/40 bg-accent/5 px-4 py-3 text-accent transition hover:bg-accent/10">
          <FileText size={20} aria-hidden className="shrink-0" />
          <span>
            <span className="block text-[0.9rem] font-semibold">{S.ts.procedure}</span>
            <span className="block text-[0.72rem] text-ink-dim">{smi?.t} · {S.cards.page(e.p)}</span>
          </span>
        </DocLink>
        <p className="text-[0.75rem] text-ink-faint">{S.ts.procedureNote}</p>
        <Actions x={e} ask={`Vande Bharat driver display fault "${e.t}": isolation procedure and checks`} />
      </div>
    );
  }
  const { g, i } = sel;
  const f = g.rows[i];
  const n = f.c.length;
  const causal = listsCauses(g.cols);
  return (
    <div className="space-y-3" data-detail={`${g.id}/${i + 1}`} aria-live="polite">
      <p className="text-[0.72rem] font-semibold uppercase tracking-wide text-accent">
        {g.name} · <DocLink d={manual} p={f.c[0]?.p || g.p}>{S.cards.page(f.c[0]?.p || g.p)}</DocLink>
      </p>
      <h2 className="text-[1.1rem] font-semibold leading-snug text-ink">
        {!norm(f.f).startsWith(norm(g.cols[0])) && <span className="text-ink-faint">{g.cols[0]}: </span>}{f.f}
      </h2>
      <PlaceLine x={g} />
      <Actions x={g} ask={`Vande Bharat ${g.name}, "${f.f}": possible causes and the checks to do`} practise={causal ? g.id : undefined} />
      {(causal || n > 1) && <p className="pt-1 text-[0.75rem] font-semibold text-ink-dim">{causal ? S.ts.causes(n) : S.ts.entries(n)}</p>}
      <ol className="space-y-2">
        {f.c.map((e, j) => (
          <li key={j} data-cause className="rounded-xl border border-line/15 bg-bg-card px-3 py-2.5 text-[0.82rem] leading-relaxed">
            <p className="mb-1 flex text-[0.68rem] uppercase tracking-wide text-ink-faint">
              <span className="flex-1">{causal ? S.ts.cause(j + 1, n) : n > 1 ? S.ts.entry(j + 1, n) : ""}</span>
              <DocLink d={manual} p={e.p}>{S.cards.page(e.p)}</DocLink>
            </p>
            {entryColumns(g.cols, e).map(([label, steps]) => (
              <div key={label} className="[&+&]:mt-1.5">
                <b className="text-ink-dim">{label}</b>
                {steps.length === 1 ? <p className="text-ink">{steps[0]}</p> : (
                  <ul className="list-disc space-y-0.5 pl-4 text-ink marker:text-ink-faint">
                    {steps.map((s, k) => <li key={k}>{s}</li>)}
                  </ul>
                )}
              </div>
            ))}
          </li>
        ))}
      </ol>
      <p className="text-[0.7rem] text-ink-faint">{manual?.t}{manual?.n ? ` · ${manual.n}` : ""}{manual?.dt ? ` · ${railDate(manual.dt)}` : ""}</p>
    </div>
  );
}

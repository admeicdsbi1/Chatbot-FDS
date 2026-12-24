"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Play, RotateCcw } from "lucide-react";
import { S } from "@/lib/nidaan/strings";
import { pageUrl, type Doc } from "@/lib/nidaan/cards";
import { stepPos, stepView, type DduScene, type DduStep } from "@/lib/nidaan/troubleshoot";
import { BU_NAMES, buOf, CARS, FORMATIONS, LABELS, trailerOf, type Cars } from "@/lib/nidaan/rake";

/**
 * A driver-display fault played step by step (data: ingest/ddu_scenes.json). First the alarm as the
 * DDU raises it, then each isolation step quoted from the SMI, while the embedded 3D coach (driven
 * through `onView`) flies in to the step's part on the right coach. The presenter marks which coach
 * (or basic unit) has the fault on the rake strip. The DDU panel is redrawn after the SMI's screen
 * pictures; the original picture can be shown beside it.
 */
type View = Record<string, unknown>;
const DEFAULT_POS = 5;

export default function DriverScene({ id, s, smi, onView, presenting, onPresent }: {
  id: string; s: DduScene; smi?: Doc; onView: (v: View | null) => void; presenting: boolean; onPresent: (on: boolean) => void;
}) {
  const [step, setStep] = useState(-1);   // -1: the alarm
  const [marked, setMarked] = useState(s.start ?? DEFAULT_POS);
  const [cars, setCars] = useState<Cars>(16);
  const [orig, setOrig] = useState(false);
  const n = s.steps.length;
  const cur = step >= 0 ? s.steps[step] : null;

  useEffect(() => {
    if (cur) { onView(stepView(cur, marked, cars)); return; }
    // the alarm: the marked coach (or its unit's compressor coach), its first faulty part in red, not yet zoomed
    const first = s.steps.find((x) => x.at !== "cab" && x.part);
    onView(first ? { ...stepView(first, marked, cars), zoom: false } : null);
  }, [cur, marked, cars, s, onView]);
  useEffect(() => () => onView(null), [onView]);

  const btn = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[0.8rem] font-medium transition disabled:opacity-40";
  const href = (p: number) => pageUrl(smi, p);

  return (
    <div className="space-y-3" data-scene={id}>
      <Rake s={s} cars={cars} marked={marked} onMark={setMarked} step={cur}
        onCars={(n) => { setCars(n); if (marked > n) setMarked(s.start ?? DEFAULT_POS); }} />

      <Screen s={s} step={step} />
      <p className="text-[0.68rem] leading-snug text-ink-faint">
        {S.ddu.redrawn(cur ? cur.p : s.screen_p)}{" "}
        <button type="button" className="text-accent hover:underline" onClick={() => setOrig((o) => !o)} data-original-toggle>
          {orig ? S.ddu.hideOriginal : S.ddu.original}</button>
      </p>
      {orig && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/ddu/${id}.webp`} alt={`${S.ddu.original}: ${s.title}`} className="w-full rounded-lg border border-line/20" data-original />
      )}

      <div className="rounded-xl border border-line/15 bg-bg-card px-3.5 py-3" data-step={step} aria-live="polite">
        <p className="flex items-center text-[0.68rem] font-semibold uppercase tracking-wide text-accent">
          <span className="flex-1">{cur ? S.ddu.step(step + 1, n) : S.ddu.alarm}</span>
          {href(cur ? cur.p : s.faults_p) && (
            <a href={href(cur ? cur.p : s.faults_p)} target="_blank" rel="noopener" className="font-normal normal-case text-accent hover:underline">
              {S.cards.page(cur ? cur.p : s.faults_p)}</a>
          )}
        </p>
        {cur ? (
          <>
            {cur.case && <p className="mt-1 text-[0.75rem] font-semibold text-ink-dim">{cur.case}</p>}
            <p className="mt-1 text-[0.95rem] leading-snug text-ink">{cur.t}</p>
            <StepPlace st={cur} marked={marked} cars={cars} />
          </>
        ) : (
          <>
            {s.faults.map((f) => <p key={f} className="mt-1 text-[0.95rem] font-semibold leading-snug text-ink">{f}</p>)}
            {s.effect && <p className="mt-1 text-[0.8rem] text-ink-dim">{s.effect}.</p>}
          </>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setStep((k) => Math.max(-1, k - 1))} disabled={step < 0}
            className={`${btn} border border-line/20 text-ink-dim hover:text-accent`}><ChevronLeft size={14} aria-hidden /> {S.ddu.back}</button>
          {step < n - 1 ? (
            <button type="button" onClick={() => setStep((k) => k + 1)} className={`${btn} bg-accent text-white`} data-next>
              {step < 0 ? <><Play size={14} aria-hidden /> {S.ddu.play}</> : <>{S.ddu.next} <ChevronRight size={14} aria-hidden /></>}</button>
          ) : (
            <button type="button" onClick={() => setStep(-1)} className={`${btn} border border-accent/40 text-accent`}>
              <RotateCcw size={14} aria-hidden /> {S.ddu.restart}</button>
          )}
          <button type="button" onClick={() => onPresent(!presenting)} className={`${btn} ml-auto border border-line/20 text-ink-dim hover:text-accent`} data-present>
            {presenting ? <><Minimize2 size={14} aria-hidden /> {S.ddu.exitPresent}</> : <><Maximize2 size={14} aria-hidden /> {S.ddu.present}</>}</button>
        </div>
      </div>
    </div>
  );
}

function StepPlace({ st, marked, cars }: { st: DduStep; marked: number; cars: Cars }) {
  const pos = stepPos(st, marked, cars);
  return (
    <p className="mt-1.5 text-[0.75rem] text-ink-faint" data-step-place={st.part || "none"}>
      {st.part ? <>{S.ddu.shownOn}: <span className="text-ink-dim">{st.pn}</span> <span className="font-mono">({st.part} · {LABELS[cars][pos - 1]} {FORMATIONS[cars][pos - 1]})</span>
        {st.near && <span className="ml-1.5 rounded bg-accent-amber/15 px-1 text-accent-amber">{S.ddu.near}</span>}</> : null}
      {st.where && <span className="block text-accent-amber">{st.where}</span>}
      {st.site && <span className="mt-0.5 block text-ink-dim" data-site>{st.site}</span>}
    </p>
  );
}

/** The rake of 16 or 20 coaches in basic units: the marked coach (or unit) in red, the step's coach outlined. */
function Rake({ s, cars, marked, onMark, onCars, step }: {
  s: DduScene; cars: Cars; marked: number; onMark: (p: number) => void; onCars: (n: Cars) => void; step: DduStep | null;
}) {
  const bu = s.unit === "bu", rake = FORMATIONS[cars];
  const shown = step ? stepPos(step, marked, cars) : bu ? trailerOf(marked, cars) : marked;
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-[0.7rem]">
        <span className="font-semibold uppercase tracking-wide text-ink-faint">{S.ddu.rake}</span>
        <span className="text-accent-red" data-marked={marked}>
          {bu ? S.ddu.markedBu(BU_NAMES[cars][buOf(marked)], LABELS[cars][trailerOf(marked, cars) - 1]) : S.ddu.marked(`${LABELS[cars][marked - 1]} ${rake[marked - 1]}`)}</span>
        <span className="ml-auto flex gap-0.5" role="group" aria-label={S.ddu.rake}>
          {CARS.map((n) => (
            <button key={n} type="button" onClick={() => onCars(n)} aria-pressed={n === cars} data-cars={n}
              className={`rounded px-1.5 py-0.5 ${n === cars ? "bg-accent text-white" : "border border-line/25 text-ink-dim hover:text-accent"}`}>
              {S.ddu.cars(n)}</button>
          ))}
        </span>
      </div>
      <div className="flex gap-0.5" role="group" aria-label={S.ddu.rake}>
        {rake.map((t, i) => {
          const pos = i + 1;
          const hit = bu ? buOf(pos) === buOf(marked) : pos === marked;
          return (
            <button key={pos} type="button" data-coach={pos} onClick={() => onMark(pos)} title={`${LABELS[cars][i]} ${t}`}
              className={`relative flex-1 rounded-[3px] border py-1 text-center text-[0.58rem] leading-tight transition ${i % 4 === 3 && i < rake.length - 1 ? "mr-1.5" : ""}
                ${hit ? (bu && pos !== trailerOf(marked, cars) ? "border-accent-red/50 bg-accent-red/15 text-accent-red" : "border-accent-red bg-accent-red text-white") : "border-line/25 bg-bg-card text-ink-dim hover:border-accent/50"}
                ${pos === shown ? "ring-2 ring-accent ring-offset-1 ring-offset-bg-card" : ""}`}>
              <b className="block">{LABELS[cars][i]}</b>{t}
            </button>
          );
        })}
      </div>
      <p className="text-[0.66rem] text-ink-faint">{bu ? S.ddu.pickBu : S.ddu.pickCoach}</p>
    </div>
  );
}

/** The DDU, redrawn after the SMI's screen pictures: the main screen with the alarm, then the help
 *  screen with the isolation procedure, the current step lit, and its softkey. */
function Screen({ s, step }: { s: DduScene; step: number }) {
  const cur = step >= 0 ? s.steps[step] : null;
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {   // keep the lit step in the list's view, without scrolling the page
    const box = list.current, row = box?.querySelector<HTMLElement>(`[data-ddu-step="${step}"]`);
    if (!box || !row) return;
    const top = row.offsetTop - box.offsetTop;
    if (top < box.scrollTop || top + row.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTo({ top: Math.max(0, top - box.clientHeight / 3), behavior: "smooth" });
  }, [step]);
  const cell = "border border-white/80 px-1.5 py-0.5";
  return (
    <div className="select-none rounded-xl bg-neutral-800 p-2 shadow-lg" data-ddu>
      <div className="overflow-hidden rounded-md bg-black font-[Arial,Helvetica,sans-serif] text-white">
        <div className="grid grid-cols-[1.2fr_2fr_0.8fr_0.8fr] text-[0.62rem] font-bold">
          <span className={cell}>Train:</span><span className={cell} /><span className={cell} /><span className={cell} />
        </div>
        <div className="grid grid-cols-10 gap-px bg-black px-px text-[0.6rem] font-bold text-black">
          {Array.from({ length: 10 }, (_, i) => (
            <span key={i} className="h-4 rounded-[2px] bg-[#E8E2B0] text-center leading-4">{i === 8 ? "Rake" : ""}</span>
          ))}
        </div>

        {!cur ? (
          <div className="space-y-2 p-2" data-ddu-alarm>
            <div className="flex gap-1.5">
              <div className="flex flex-1 flex-col gap-1">
                <div className="min-h-[1.6rem] bg-[#F5F500] px-2 py-0.5 text-[0.72rem] font-bold leading-tight text-black">
                  {s.faults.map((f) => <span key={f} className="block">{f}</span>)}
                </div>
                <div className="h-5 bg-[#13E5B5]" />
                <div className="h-5 bg-[#F50000]" />
              </div>
              <div className="flex w-[5.5rem] flex-col gap-1 text-[0.62rem] font-bold">
                <span className="bg-[#F5F500] py-0.5 text-center text-black">{S.ddu.acknowledge}</span>
                <span className="flex gap-1"><span className="flex-1 bg-[#13E5B5] text-center text-black">▼</span><span className="flex-1 bg-[#13E5B5] text-center text-black">▲</span></span>
                <span className="animate-pulse bg-[#F5F500] py-0.5 text-center text-[#1d3fd1] ring-2 ring-[#1d3fd1]" data-ddu-legend>{s.legend}</span>
              </div>
            </div>
            <div className="flex items-center gap-3 px-1 text-[0.65rem]">
              <span className="font-semibold text-[#FFA000]">{S.ddu.traction}</span>
              {s.lamp && (
                <span className="ml-auto flex items-center gap-1.5" title={S.ddu.lamp}>
                  <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-[#F50000] ring-2 ring-neutral-400" />
                  <span className="font-bold">{s.lamp}</span>
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="p-1.5" data-ddu-help>
            <p className="border border-white/70 py-1 text-center text-[0.8rem] font-bold text-[#FFA000]">{s.title}</p>
            <div ref={list} className="relative max-h-[15rem] overflow-y-auto px-1.5 py-1 text-[0.68rem] font-bold leading-snug">
              {s.conditions?.map((c) => <p key={c}>{c}</p>)}
              <p className="my-1 truncate text-center tracking-tight">{"*".repeat(8)}{S.ddu.procedure}{"*".repeat(8)}</p>
              {s.steps.map((st, k) => (
                <div key={k}>
                  {st.case && st.case.includes(":") && <p className="mt-1">{st.case}</p>}
                  <p className={`rounded-sm px-1 ${k === step ? "bg-[#F5F500] text-black" : k < step ? "text-white/55" : ""}`} data-ddu-step={k} aria-current={k === step ? "step" : undefined}>
                    {k + 1}. {st.t}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex gap-2 border-t border-white/30 px-2 py-1">
          {s.softkeys.map((k) => (
            <span key={k} data-softkey={k} data-on={cur?.key === k || undefined}
              className={`rounded-sm border px-2 py-0.5 text-center text-[0.6rem] font-bold leading-tight ${cur?.key === k ? "border-[#F5F500] bg-[#F5F500] text-black" : "border-white/50 bg-gradient-to-b from-neutral-500 to-neutral-800"}`}>
              {k}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

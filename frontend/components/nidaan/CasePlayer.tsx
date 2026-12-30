"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, MessageCircle, Printer, X } from "lucide-react";
import { carsOf, isVB, viewerSrc } from "@/lib/nidaan/rake";
import { S } from "@/lib/nidaan/strings";
import type { CaseDetail, Media } from "@/lib/nidaan/types";
import { Actions, Analysis, Facts, LocationStrip, Lessons, Narrative, PHASES, RefItem, SelfTest } from "./CaseParts";
import PdfSheet, { type Sheet } from "./PdfSheet";

/**
 * The case player: step list | 3D viewer + location strip | narrative and evidence,
 * then the analysis. The viewer is the forked coach viewer, same origin, driven by
 * postMessage with each step's `view` (see public/viewer/viewer-bridge.js).
 */
export default function CasePlayer({ d, related, printHref }: {
  d: CaseDetail; related?: Record<string, number>; printHref?: string;
}) {
  const c = d.case;
  const [i, setI] = useState(0);
  const [ready, setReady] = useState(false);
  const [no3d, setNo3d] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [askSrc, setAskSrc] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const askFrame = useRef<HTMLIFrameElement>(null);
  const step = c.steps[i];
  const last = c.steps.length - 1;
  const [src] = useState(() => viewerSrc(step.view.coach_type || c.incident.coach_type));   // built once, as the first step needs it
  // what "Ask about this" tells the chatbot: this case, this step, the parts it shows
  const askCtx = {
    case_id: c.case_id, step_id: step.id, coach_type: step.view.coach_type || c.incident.coach_type,
    part_ids: [...new Set([step.view.focus_part, ...(step.view.highlight || []).map((h) => h.part_id)].filter(Boolean) as string[])],
  };
  function openAsk() {
    const q = new URLSearchParams({ case: askCtx.case_id, step: askCtx.step_id, parts: askCtx.part_ids.join(","), coach: askCtx.coach_type });
    setAskSrc("/ask?" + q.toString());
  }

  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === "vb:ready") { setReady(true); setNo3d(!!e.data.no3d); }
    };
    addEventListener("message", on);
    return () => removeEventListener("message", on);
  }, []);

  useEffect(() => {
    if (!ready || no3d) return;
    frame.current?.contentWindow?.postMessage(
      { type: "vb:view", cars: carsOf(c), labels: "step", ...step.view, context: { case_id: c.case_id, parts: c.parts, related } }, location.origin);
  }, [ready, no3d, step, c, related]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || sheet) return;
      if (e.key === "ArrowRight") setI((x) => Math.min(x + 1, last));
      if (e.key === "ArrowLeft") setI((x) => Math.max(x - 1, 0));
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [last, sheet]);

  // an open chat follows the step
  useEffect(() => {
    if (askSrc) askFrame.current?.contentWindow?.postMessage({ type: "nidaan:context", context: askCtx }, location.origin);
  }, [i]);

  useEffect(() => {   // the next step's photos, so that they are there when it opens
    (c.media || []).filter((m) => IMAGE.test(m.file) && d.media[m.id] && c.steps[i + 1]?.evidence?.includes(m.id))
      .forEach((m) => { new Image().src = d.media[m.id]; });
  }, [c, d.media, i]);

  const refs = c.references.filter((r) => step.evidence?.includes(r.ref_id));
  const media = (c.media || []).filter((m) => step.evidence?.includes(m.id));

  return (
    <div className={`space-y-5 ${askSrc ? "lg:pr-[28rem]" : ""}`}>   {/* room for the chat drawer */}
      <div className="flex items-start justify-between gap-3">
        <Facts c={c} version={d.version} />
        <div className="flex shrink-0 flex-col gap-2">
          <button type="button" onClick={openAsk}
            className="flex items-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 text-[0.8rem] font-semibold text-white">
            <MessageCircle size={14} aria-hidden /> {S.chat.ask}
          </button>
          {printHref && (
            <Link href={printHref} className="flex items-center gap-1.5 rounded-lg border border-line/20 px-2.5 py-1.5 text-[0.8rem] text-ink-dim hover:text-accent">
              <Printer size={14} aria-hidden /> {S.player.print}
            </Link>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[13rem_minmax(0,1fr)_22rem]">
        <nav aria-label={S.player.steps} className="space-y-3">
          {PHASES.filter((p) => c.steps.some((s) => s.phase === p)).map((p) => (
            <div key={p}>
              <p className="mb-1 text-[0.7rem] font-semibold uppercase tracking-wide text-ink-faint">{S.phases[p]}</p>
              <ol className="space-y-1">
                {c.steps.map((s, k) => s.phase === p && (
                  <li key={s.id}>
                    <button type="button" onClick={() => setI(k)} aria-current={k === i ? "step" : undefined}
                      className={`w-full rounded-lg px-2.5 py-1.5 text-left text-[0.82rem] leading-snug transition ${
                        k === i ? "bg-accent/10 font-semibold text-accent" : "text-ink-dim hover:bg-line/5"}`}>
                      {k + 1}. {s.title}
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          ))}
          <p className="hidden text-[0.7rem] text-ink-faint lg:block">{S.player.keys}</p>
        </nav>

        <div className="min-w-0 space-y-3">
          {isVB(c) ? (
            <iframe ref={frame} src={src} title="3D coach view"
              className={`w-full rounded-xl border border-line/15 bg-bg-sunken ${no3d ? "h-32" : "h-[22rem] sm:h-[28rem]"}`} />
          ) : (
            <p className="rounded-xl border border-line/15 bg-bg-sunken px-3 py-2 text-[0.8rem] text-ink-dim" data-no-viewer>{S.player.nbrr}</p>
          )}
          <LocationStrip c={c} step={step} />
          <div className="flex justify-between">
            <button type="button" disabled={i === 0} onClick={() => setI(i - 1)}
              className="flex items-center gap-1 rounded-lg border border-line/20 px-3 py-1.5 text-[0.8rem] disabled:opacity-40">
              <ChevronLeft size={14} aria-hidden /> {S.player.prev}
            </button>
            <span className="self-center text-[0.75rem] text-ink-faint">{i + 1} / {c.steps.length}</span>
            <button type="button" disabled={i === last} onClick={() => setI(i + 1)}
              className="flex items-center gap-1 rounded-lg border border-line/20 px-3 py-1.5 text-[0.8rem] disabled:opacity-40">
              {S.player.next} <ChevronRight size={14} aria-hidden />
            </button>
          </div>
        </div>

        <aside className="min-w-0 space-y-3" aria-live="polite">
          <p className="text-[0.72rem] font-semibold uppercase tracking-wide text-accent">{S.phases[step.phase]}</p>
          <h2 className="text-[1.05rem] font-semibold leading-snug text-ink">{step.title}</h2>
          <Narrative md={step.narrative_md} />
          {refs.length > 0 && (
            <>
              <h3 className="pt-1 text-[0.8rem] font-semibold text-ink">{S.player.references}</h3>
              <ul className="space-y-2">
                {refs.map((r) => (
                  <RefItem key={r.ref_id} r={r} url={r.doc_id ? d.docs[r.doc_id] : undefined}
                    onOpen={(url, page, title) => setSheet({ url, page, title })} />
                ))}
              </ul>
            </>
          )}
          {media.length > 0 && (
            <>
              <h3 className="pt-1 text-[0.8rem] font-semibold text-ink">{S.player.media}</h3>
              <ul className="space-y-2">
                {media.map((m) => <MediaItem key={m.id} m={m} url={d.media[m.id]} onOpen={setSheet} />)}
              </ul>
            </>
          )}
        </aside>
      </div>

      <div className="max-w-reading">
        <Analysis c={c} />
        <Actions c={c} />
        <Lessons c={c} />
        <SelfTest c={c} />
      </div>

      {sheet && <PdfSheet sheet={sheet} onClose={() => setSheet(null)} />}
      {askSrc && (
        <div role="dialog" aria-label={S.chat.askTitle} className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-line/15 bg-bg-panel shadow-rail">
          <div className="flex items-center gap-2 border-b border-line/15 px-3 py-2">
            <p className="flex-1 text-[0.85rem] font-semibold text-ink">{S.chat.askTitle}</p>
            <button type="button" onClick={() => setAskSrc("")} aria-label={S.player.close} className="rounded p-1 text-ink-dim hover:bg-line/10"><X size={16} /></button>
          </div>
          {/* the existing chat UI, same origin, told which case and step it is about */}
          <iframe ref={askFrame} src={askSrc} title={S.chat.askTitle} className="w-full flex-1" />
        </div>
      )}
    </div>
  );
}

const IMAGE = /\.(jpe?g|png|gif|webp)$/i;
function MediaItem({ m, url, onOpen }: { m: Media; url?: string; onOpen: (s: Sheet) => void }) {
  const caption = <p className="mt-1 text-[0.75rem] text-ink-dim">{m.id} · {m.caption}</p>;
  if (!url) return <li>{caption}</li>;
  if (IMAGE.test(m.file))
    return <li><a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={m.caption} decoding="async" className="w-full rounded-lg border border-line/15" /></a>{caption}</li>;
  if (/\.(mp4|webm)$/i.test(m.file))
    return <li><video src={url} controls className="w-full rounded-lg" />{caption}</li>;
  if (/\.pdf$/i.test(m.file))
    return (
      <li>
        <button type="button" onClick={() => onOpen({ url, title: m.caption })}
          className="text-[0.8rem] font-medium text-accent underline decoration-dotted">{m.file}</button>
        {caption}
      </li>
    );
  return <li><a href={url} target="_blank" rel="noopener noreferrer" className="text-[0.8rem] text-accent underline">{m.file}</a>{caption}</li>;
}

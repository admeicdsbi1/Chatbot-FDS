"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Printer, X } from "lucide-react";
import { S } from "@/lib/nidaan/strings";
import type { CaseDetail, Media } from "@/lib/nidaan/types";
import { Actions, Analysis, Facts, LocationStrip, Lessons, Narrative, PHASES, RefItem, SelfTest } from "./CaseParts";

type Sheet = { url: string; page?: number; title: string };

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
  const frame = useRef<HTMLIFrameElement>(null);
  const step = c.steps[i];
  const last = c.steps.length - 1;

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
      { type: "vb:view", ...step.view, context: { case_id: c.case_id, parts: c.parts, related } }, location.origin);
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

  const refs = c.references.filter((r) => step.evidence?.includes(r.ref_id));
  const media = (c.media || []).filter((m) => step.evidence?.includes(m.id));

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <Facts c={c} version={d.version} />
        {printHref && (
          <a href={printHref} className="flex shrink-0 items-center gap-1.5 rounded-lg border border-line/20 px-2.5 py-1.5 text-[0.8rem] text-ink-dim hover:text-accent">
            <Printer size={14} aria-hidden /> {S.player.print}
          </a>
        )}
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
          <iframe ref={frame} src="/viewer/coach.html?ui=min" title="3D coach view"
            className={`w-full rounded-xl border border-line/15 bg-bg-sunken ${no3d ? "h-32" : "h-[22rem] sm:h-[28rem]"}`} />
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
    </div>
  );
}

function MediaItem({ m, url, onOpen }: { m: Media; url?: string; onOpen: (s: Sheet) => void }) {
  const caption = <p className="mt-1 text-[0.75rem] text-ink-dim">{m.id} · {m.caption}</p>;
  if (!url) return <li>{caption}</li>;
  if (/\.(jpe?g|png|gif|webp)$/i.test(m.file))
    return <li><a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={m.caption} className="w-full rounded-lg border border-line/15" /></a>{caption}</li>;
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

/** A PDF opened at its cited page, beside the case. The browser's own PDF viewer reads
 *  #page=N; phones that cannot show a PDF inline get the new-tab link. */
export function PdfSheet({ sheet, onClose }: { sheet: Sheet; onClose: () => void }) {
  const src = sheet.page ? `${sheet.url}#page=${sheet.page}` : sheet.url;
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={sheet.title} className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <div className="flex h-full w-full max-w-3xl flex-col bg-bg-panel shadow-rail" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line/15 px-3 py-2">
          <p className="min-w-0 flex-1 truncate text-[0.85rem] font-semibold text-ink">
            {sheet.title}{sheet.page ? ` · ${S.player.openAt(sheet.page)}` : ""}
          </p>
          <a href={src} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[0.78rem] text-accent">
            <ExternalLink size={13} aria-hidden /> {S.player.openNewTab}
          </a>
          <button type="button" onClick={onClose} aria-label={S.player.close} className="rounded p-1 text-ink-dim hover:bg-line/10"><X size={16} /></button>
        </div>
        <iframe key={src} src={src} title={sheet.title} className="w-full flex-1" />
      </div>
    </div>
  );
}

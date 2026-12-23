"use client";
import { useState } from "react";
import { FileText } from "lucide-react";
import Markdown from "@/components/Markdown";
import { S } from "@/lib/nidaan/strings";
import { carsOf, FORMATIONS, isVB, LABELS, labelIn, type Cars } from "@/lib/nidaan/rake";
import type { Case, Location, Reference, Step, Tone } from "@/lib/nidaan/types";

// Pieces shared by the case player, the print view and the library.

export const PHASES = ["symptom", "detection", "isolation", "investigation", "root-cause", "corrective", "preventive", "lesson"];
const RANK: Record<Tone, number> = { fault: 4, suspect: 3, info: 2, ok: 1 };
// the same four colours the 3D viewer tints with (viewer-bridge.js TONES)
export const TONE_BG: Record<Tone, string> = {
  fault: "bg-[#DC2626]", suspect: "bg-[#F59E0B]", ok: "bg-[#16A34A]", info: "bg-[#2563EB]",
};
export const ROLE_TONE: Record<string, Tone> = { failed: "fault", contributing: "suspect", "inspected-ok": "ok" };
const worst = (tones: Tone[]) => tones.sort((a, b) => RANK[b] - RANK[a])[0];

/* ---- rake of 8, 16 or 20 coaches ---- */
// whole class names, for Tailwind to find
const COLS: Record<Cars, [string, string]> = {
  8: ["grid-cols-4", "sm:grid-cols-8"],
  16: ["grid-cols-8", "sm:grid-cols-[repeat(16,minmax(0,1fr))]"],
  20: ["grid-cols-10", "sm:grid-cols-[repeat(20,minmax(0,1fr))]"],
};
export function Rake({ cell, onPick, label, oneRow = true, cars = 16 }: {
  cell: (pos: string) => { tone?: Tone; heat?: number; selected?: boolean; title?: string };
  onPick?: (pos: string) => void;
  label: string;
  /** false: always two rows, for narrow columns (the player's strip) */
  oneRow?: boolean;
  cars?: Cars;
}) {
  return (
    <div role="group" aria-label={label} data-cars={cars}
      className={`grid ${COLS[cars][0]} gap-1 ${oneRow ? COLS[cars][1] : ""}`}>
      {FORMATIONS[cars].map((type, i) => {
        const pos = `C${i + 1}`, name = LABELS[cars][i], c = cell(pos);
        const Tag = onPick ? "button" : "div";
        return (
          <Tag
            key={pos}
            {...(onPick ? { type: "button" as const, onClick: () => onPick(pos), "aria-pressed": !!c.selected } : {})}
            title={c.title ? `${name}: ${c.title}` : `${name} · ${type}`}
            data-pos={pos}
            className={`relative flex flex-col items-center rounded-md border px-0.5 py-1 text-[0.68rem] leading-tight transition ${
              c.selected ? "border-accent ring-2 ring-accent/40" : "border-line/15"
            } ${onPick ? "hover:border-accent/60" : ""}`}
            style={c.heat ? { background: `rgb(var(--accent) / ${0.1 + 0.3 * c.heat})` } : undefined}   // capped so the labels stay readable
          >
            <b className="text-ink">{name}</b>
            <span className="text-ink-faint">{type}</span>
            {c.tone && <i className={`absolute -top-1 right-0.5 h-2.5 w-2.5 rounded-full ${TONE_BG[c.tone]}`} aria-hidden />}
          </Tag>
        );
      })}
    </div>
  );
}

/* ---- where on the train: the step's highlighted parts that have a location ---- */
export function marksOf(c: Case, step: Step) {
  const out: { tone: Tone; loc: Location; coach: string }[] = [];
  for (const h of step.view.highlight || [])
    for (const p of c.parts)
      if (p.part_id === h.part_id && p.location)
        out.push({ tone: h.tone, loc: p.location, coach: p.location.coach_position || c.incident.coach_position });
  return out;
}

export function LocationStrip({ c, step }: { c: Case; step: Step }) {
  if (!isVB(c)) return null;
  const marks = marksOf(c, step);
  const coach = step.view.coach_position || c.incident.coach_position;
  const here = marks.filter((m) => m.coach === coach);
  const toneAt = (bogie: number, axle: number, side: string) => worst(here.filter(({ loc }) =>
    (loc.bogie ?? (loc.axle ? Math.ceil(loc.axle / 2) : null)) === bogie
    && (!loc.axle || loc.axle === axle)
    && (!loc.side || loc.side === "centre" || loc.side === side)).map((m) => m.tone));
  return (
    <section aria-label={S.player.location} className="space-y-2">
      <Rake label={S.player.location} oneRow={false} cars={carsOf(c)} cell={(pos) => ({
        selected: pos === coach,
        tone: worst(marks.filter((m) => m.coach === pos).map((m) => m.tone)),
      })} />
      <div className="flex flex-wrap items-start gap-3 text-[0.72rem] text-ink-dim">
        <span className="pt-4 font-semibold text-ink">{labelIn(c, coach)} · {FORMATIONS[carsOf(c)][+coach.slice(1) - 1]}</span>
        {[1, 2].map((b) => (
          <div key={b} data-bogie={b}>
            <div className="mb-0.5 font-medium">{S.player.bogie(b)}</div>
            <div className="grid grid-cols-[auto_repeat(2,2.25rem)] gap-0.5">
              <span />
              {[1, 2].map((k) => <span key={k} className="text-center">{S.player.axle((b - 1) * 2 + k)}</span>)}
              {["L", "R"].map((side) => [
                <span key={side} className="pr-1 text-right">{side}</span>,
                ...[1, 2].map((k) => {
                  const axle = (b - 1) * 2 + k, tone = toneAt(b, axle, side);
                  return (
                    <span key={`${side}${k}`} data-cell={`B${b}-A${axle}-${side}`} data-tone={tone || ""}
                      className={`h-5 rounded border border-line/20 ${tone ? TONE_BG[tone] : "bg-bg-sunken"}`} />
                  );
                }),
              ])}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ---- header facts ---- */
export function Facts({ c, version }: { c: Case; version?: number }) {
  const i = c.incident;
  const facts: [string, string | null | undefined][] = [
    [S.facts.date, i.date], [S.facts.depot, i.depot], [S.facts.coach, `${labelIn(c, i.coach_position)} · ${i.coach_type} · ${isVB(c) ? S.ddu.cars(carsOf(c)) : S.player.namoBharat}`],
    [S.facts.detection, i.detection_method], [S.facts.speed, i.speed_kmph != null ? `${i.speed_kmph} km/h` : null],
    [S.facts.lastSchedule, i.last_schedule ? [i.last_schedule.type, i.last_schedule.date].filter(Boolean).join(" · ") : null],
    [S.facts.loss, i.punctuality_loss_min != null ? `${i.punctuality_loss_min} min` : null],
  ];
  return (
    <header className="space-y-2">
      <p className="text-[0.75rem] font-medium text-ink-faint">
        {c.case_id}{version ? ` · ${S.player.version(version)}` : ""}
      </p>
      <h1 className="text-xl font-semibold leading-snug text-ink">{c.title}</h1>
      <div className="flex flex-wrap gap-1.5 text-[0.75rem]">
        <span className="rounded-full bg-accent/10 px-2 py-0.5 font-medium text-accent">{c.classification.system}</span>
        <span className="rounded-full border border-accent-amber/40 px-2 py-0.5 text-accent-amber">{c.classification.severity}</span>
        <span className="rounded-full border border-line/20 px-2 py-0.5 text-ink-dim">{c.classification.failure_mode}</span>
      </div>
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[0.8rem]">
        {facts.filter(([, v]) => v).map(([k, v]) => (
          <div key={k}><dt className="inline text-ink-faint">{k}: </dt><dd className="inline text-ink">{v}</dd></div>
        ))}
      </dl>
      <p className="max-w-reading text-[0.9rem] leading-relaxed text-ink-dim">{c.summary}</p>
    </header>
  );
}

/* ---- one cited reference ---- */
export function RefItem({ r, url, onOpen }: { r: Reference; url?: string; onOpen?: (url: string, page: number, title: string) => void }) {
  const meta = [r.issuer, r.letter_no, r.date, r.clause && `cl. ${r.clause}`].filter(Boolean).join(" · ");
  return (
    <li className="rounded-xl border border-line/15 bg-bg-sunken px-3 py-2" data-ref={r.ref_id}>
      <p className="flex gap-2 text-[0.82rem] font-semibold leading-snug text-ink">
        <FileText size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden />
        <span><span className="text-ink-faint">{r.ref_id} </span>{r.title}</span>
      </p>
      {meta && <p className="mt-0.5 text-[0.72rem] text-ink-faint">{meta}</p>}
      <p className="mt-1 text-[0.8rem] text-ink-dim">{r.relevance}</p>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {url && onOpen
          ? (r.pages?.length ? r.pages : [1]).map((p) => (
              <button key={p} type="button" onClick={() => onOpen(url, p, r.title)}
                className="rounded-md border border-accent/40 px-2 py-0.5 text-[0.72rem] font-medium text-accent hover:bg-accent/10">
                {S.player.openAt(p)}
              </button>
            ))
          : <span className="text-[0.72rem] text-ink-faint">
              {url ? (r.pages || []).map(S.player.openAt).join(", ") : S.player.notInLibrary}
            </span>}
      </div>
    </li>
  );
}

/* ---- analysis, actions, lessons, self-test ---- */
const H2 = ({ children }: { children: React.ReactNode }) => (
  <h2 className="mb-2 mt-6 text-[0.95rem] font-semibold text-ink">{children}</h2>
);

export function Analysis({ c }: { c: Case }) {
  const a = c.analysis;
  return (
    <section className="break-inside-avoid">
      <H2>{S.analysis.whys}</H2>
      <ol className="space-y-1.5">
        {a.why_chain.map((w, i) => (
          <li key={i} className="flex gap-2 text-[0.85rem] text-ink-dim">
            <b className="shrink-0 text-accent">Why {i + 1}</b><span>{w}</span>
          </li>
        ))}
      </ol>
      <div className="mt-3 rounded-xl border border-accent-red/40 bg-accent-red/5 p-3">
        <p className="text-[0.75rem] font-semibold text-accent-red">
          {S.analysis.rootCause} · {S.analysis.confidence[a.confidence] || a.confidence}
        </p>
        <p className="mt-1 text-[0.9rem] text-ink">{a.root_cause}</p>
      </div>
      {!!a.contributing_factors?.length && (
        <><H2>{S.analysis.contributing}</H2><ul className="list-disc pl-5 text-[0.85rem] text-ink-dim">{a.contributing_factors.map((x, i) => <li key={i}>{x}</li>)}</ul></>
      )}
      {!!a.open_questions?.length && (
        <><H2>{S.analysis.open}</H2><ul className="list-disc pl-5 text-[0.85rem] text-ink-dim">{a.open_questions.map((x, i) => <li key={i}>{x}</li>)}</ul></>
      )}
      {a.fishbone && <Fishbone bones={a.fishbone} head={c.classification.failure_mode} />}
    </section>
  );
}

export function Fishbone({ bones, head }: { bones: Record<string, string[]>; head: string }) {
  const bone = (m: string) => (
    <div key={m} className="rounded-lg border border-line/15 bg-bg-card p-2" data-m={m}>
      <p className="text-[0.75rem] font-semibold text-accent">{S.analysis.m[m]}</p>
      <ul className="mt-1 space-y-0.5 text-[0.78rem] text-ink-dim">
        {(bones[m] || []).length ? bones[m].map((x, i) => <li key={i}>• {x}</li>) : <li className="text-ink-faint">—</li>}
      </ul>
    </div>
  );
  return (
    <>
      <H2>{S.analysis.fishbone}</H2>
      <div className="space-y-2" aria-label={S.analysis.fishbone}>
        <div className="grid gap-2 sm:grid-cols-3">{["man", "machine", "method"].map(bone)}</div>
        <div className="flex items-center gap-2" aria-hidden>
          <div className="h-0.5 flex-1 bg-ink-faint/50" />
          <div className="rounded-lg bg-accent-red px-3 py-1.5 text-[0.8rem] font-semibold text-white">{head}</div>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">{["material", "measurement", "environment"].map(bone)}</div>
      </div>
    </>
  );
}

export function Actions({ c }: { c: Case }) {
  return (
    <section className="break-inside-avoid">
      <H2>{S.analysis.actions}</H2>
      <div className="md-table-wrap scroll-area">
        <table className="w-full text-left text-[0.8rem]">
          <thead className="text-ink-faint">
            <tr><th className="py-1 pr-3" /><th className="pr-3">{S.analysis.action}</th><th className="pr-3">{S.analysis.owner}</th><th className="pr-3">{S.analysis.status}</th><th>{S.analysis.refs}</th></tr>
          </thead>
          <tbody>
            {(["immediate", "corrective", "preventive"] as const).flatMap((k) =>
              c.actions[k].map((a, i) => (
                <tr key={k + i} className="border-t border-line/10 align-top text-ink-dim">
                  <td className="py-1.5 pr-3 font-medium text-ink">{i === 0 ? S.analysis.kinds[k] : ""}</td>
                  <td className="pr-3">{a.action}</td>
                  <td className="pr-3">{a.owner_role}</td>
                  <td className="pr-3">{a.status ? S.analysis.statuses[a.status] || a.status : ""}</td>
                  <td>{a.ref_ids?.join(", ")}</td>
                </tr>
              )))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Lessons({ c }: { c: Case }) {
  if (!c.lessons?.length) return null;
  return (
    <section className="break-inside-avoid">
      <H2>{S.analysis.lessons}</H2>
      <ul className="space-y-1.5">
        {c.lessons.map((l, i) => (
          <li key={i} className="rounded-lg border-l-4 border-accent bg-accent/5 px-3 py-1.5 text-[0.85rem] text-ink">{l}</li>
        ))}
      </ul>
    </section>
  );
}

export function SelfTest({ c }: { c: Case }) {
  const [picked, setPicked] = useState<Record<number, number>>({});
  if (!c.check_questions?.length) return null;
  return (
    <section>
      <H2>{S.analysis.selfTest}</H2>
      <ol className="space-y-3">
        {c.check_questions.map((q, i) => {
          const p = picked[i];
          return (
            <li key={i} className="rounded-xl border border-line/15 p-3">
              <p className="text-[0.85rem] font-medium text-ink">{i + 1}. {q.q}</p>
              <div className="mt-2 flex flex-col gap-1">
                {q.options.map((o, j) => (
                  <button key={j} type="button" disabled={p != null} onClick={() => setPicked({ ...picked, [i]: j })}
                    className={`rounded-lg border px-2.5 py-1.5 text-left text-[0.82rem] ${
                      p == null ? "border-line/20 hover:border-accent/50"
                        : j === q.answer_index ? "border-accent-green bg-accent-green/10"
                        : j === p ? "border-accent-red bg-accent-red/10" : "border-line/10 opacity-60"}`}>
                    {o}
                  </button>
                ))}
              </div>
              {p != null && (
                <p className="mt-2 text-[0.8rem] text-ink-dim">
                  <b className={p === q.answer_index ? "text-accent-green" : "text-accent-red"}>
                    {p === q.answer_index ? S.analysis.right : S.analysis.wrong}
                  </b>{" "}{q.why}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function Narrative({ md }: { md: string }) {
  return <div className="answer-md text-[0.9rem] leading-relaxed text-ink"><Markdown>{md}</Markdown></div>;
}

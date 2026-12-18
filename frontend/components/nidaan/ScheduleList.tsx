"use client";
import { useState } from "react";
import { SCHEDULES, pageUrl, type Doc, type ScheduleGroup } from "@/lib/nidaan/cards";
import { S } from "@/lib/nidaan/strings";

const chip = "rounded-md px-1.5 py-0.5 font-mono text-[0.68rem] leading-none";

type Props = {
  groups: ScheduleGroup[];
  schedules: Record<string, { t: string; every: string }>;   // D, T, M … SS3 with their periodicity
  definedAt: number;                                         // page of `doc` that defines them
  doc: Doc;                                                  // the schedule document
};

/** A card's maintenance activities, filterable by schedule (Daily, Trip, Monthly … SS3). */
export default function ScheduleList({ groups, schedules, definedAt, doc }: Props) {
  const [at, setAt] = useState("");
  const present = SCHEDULES.filter((k) => groups.some((g) => g.items.some((it) => it.s.includes(k))));
  const count = (k: string) => groups.reduce((n, g) => n + g.items.filter((it) => it.s.includes(k)).length, 0);
  const shown = groups
    .map((g) => ({ ...g, items: at ? g.items.filter((it) => it.s.includes(at)) : g.items }))
    .filter((g) => g.items.length);

  return (
    <div className="space-y-3">
      <div role="group" aria-label={S.cards.show} className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[0.75rem] text-ink-faint">{S.cards.show}</span>
        {["", ...present].map((k) => {
          const sch = schedules[k];
          return (
            <button key={k || "all"} type="button" aria-pressed={at === k} data-sched={k || "all"}
              title={sch ? `${sch.t}: ${sch.every}` : undefined} onClick={() => setAt(k)}
              className={`rounded-full border px-2.5 py-1 text-[0.75rem] transition ${at === k
                ? "border-accent bg-accent text-bg-panel" : "border-line/20 text-ink-dim hover:border-accent/60 hover:text-accent"}`}>
              {k ? `${k === "D" ? S.cards.daily : k} · ${count(k)}` : S.cards.all}
            </button>
          );
        })}
      </div>
      {at && schedules[at] && (
        <p className="text-[0.75rem] text-ink-faint">
          {schedules[at].t}: {schedules[at].every} (
          <a className="text-accent hover:underline" href={pageUrl(doc, definedAt)} target="_blank" rel="noopener">
            {S.cards.page(definedAt)}</a>)
        </p>
      )}
      {!shown.length && <p className="text-[0.82rem] text-ink-dim">{S.cards.noneAt(at)}</p>}
      {shown.map((g) => (
        <section key={`${g.n}-${g.g}-${g.p}`} data-group={g.g} className="rounded-xl border border-line/15 bg-bg-card">
          <h3 className="flex flex-wrap items-baseline gap-x-2 border-b border-line/10 px-3 py-2 text-[0.85rem] font-semibold text-ink">
            {g.n && <span className="font-mono text-[0.72rem] text-ink-faint">{g.n}</span>}
            <span className="flex-1">{g.g}</span>
            {g.daily && <span className="text-[0.7rem] font-normal text-accent-amber">{S.cards.daily}</span>}
            <a className="text-[0.72rem] font-normal text-accent hover:underline" href={pageUrl(doc, g.p)} target="_blank" rel="noopener">
              {S.cards.page(g.p)}</a>
          </h3>
          <ol className="divide-y divide-line/10">
            {g.items.map((it, i) => (
              <li key={i} className="px-3 py-2">
                <p className="text-[0.82rem] leading-relaxed text-ink">{it.x}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  {it.s.length ? it.s.map((k) => (
                    <span key={k} title={schedules[k] ? `${schedules[k].t}: ${schedules[k].every}` : k}
                      className={`${chip} ${k === at ? "bg-accent text-bg-panel" : "bg-accent/10 text-accent"}`}>
                      {k === "D" ? S.cards.daily : k}</span>
                  )) : <span className="text-[0.7rem] italic text-ink-faint">{S.cards.intervalInText}</span>}
                  {it.p !== g.p && (
                    <a className="ml-auto text-[0.7rem] text-ink-faint hover:text-accent" href={pageUrl(doc, it.p)} target="_blank" rel="noopener">
                      {S.cards.page(it.p)}</a>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

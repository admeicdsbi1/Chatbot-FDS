"use client";
import { ClipboardList, MapPin } from "lucide-react";
import { S } from "@/lib/nidaan/strings";
import type { PartChip, RelatedCase } from "@/lib/types";

// Under a chatbot answer: the viewer parts it names, and published cases like it.

const CAMERA: Record<number, string> = { 1: "roof", 2: "assembled", 3: "saloon", 4: "underframe", 5: "bogie", 6: "assembled" };

export function locationLink(p: PartChip) {
  const coach = p.coach_types.includes("MC") ? "MC" : p.coach_types[0] || "MC";
  return `/viewer/coach.html?coach=${coach}&part=${encodeURIComponent(p.part_id)}&cam=${CAMERA[p.layer] || "assembled"}`
    + `&hl=${encodeURIComponent(p.part_id)}:info`;
}

const short = (name: string) => name.split(/\s*\(|\s+with\s+/)[0];

export default function AnswerExtras({ parts, related }: { parts?: PartChip[]; related?: RelatedCase[] }) {
  if (!parts?.length && !related?.length) return null;
  const link = "text-accent underline decoration-dotted underline-offset-2 hover:decoration-solid";
  return (
    <div className="mt-2 space-y-2">
      {!!parts?.length && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Parts in this answer">
          {parts.map((p) => (
            <li key={p.part_id} data-part={p.part_id}
              className="flex flex-wrap items-center gap-x-1.5 rounded-full border border-line/20 bg-bg-sunken px-2.5 py-1 text-[0.75rem] text-ink-dim">
              <b className="text-ink">{p.part_id}</b> {short(p.name)} ·
              <a href={locationLink(p)} target="_blank" rel="noopener noreferrer" className={`${link} flex items-center gap-0.5`}>
                <MapPin size={11} aria-hidden /> {S.chat.showLocation}
              </a>
              ·
              <a href={`/cases?part=${encodeURIComponent(p.part_id)}`} target="_top" className={link}>{S.chat.related(p.related)}</a>
            </li>
          ))}
        </ul>
      )}
      {!!related?.length && (
        <div className="rounded-xl border border-accent/25 bg-accent/5 px-3 py-2">
          <p className="flex items-center gap-1.5 text-[0.78rem] font-semibold text-accent">
            <ClipboardList size={13} aria-hidden /> {S.chat.similar}
          </p>
          <ul className="mt-1 space-y-0.5 text-[0.78rem]">
            {related.map((c) => (
              <li key={c.case_id}>
                <a href={`/cases/${encodeURIComponent(c.case_id)}`} target="_top" className={link}>{c.title}</a>
                <span className="text-ink-faint"> · {c.depot} · {c.date}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

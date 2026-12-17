"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Printer } from "lucide-react";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import { Actions, Analysis, Facts, LocationStrip, Lessons, Narrative, RefItem } from "@/components/nidaan/CaseParts";
import { getCase, useSession } from "@/lib/nidaan/api";
import { S } from "@/lib/nidaan/strings";
import type { CaseDetail } from "@/lib/nidaan/types";

/** The whole case as one page sequence, for a meeting or a PDF (browser print). */
export default function PrintPage() {
  const { id } = useParams<{ id: string }>();
  const session = useSession();
  const [d, setD] = useState<CaseDetail | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (session) getCase(decodeURIComponent(id)).then(setD).catch(() => setFailed(true));
  }, [session, id]);

  if (!d) return (<><NidaanHeader session={session} /><p className="p-5 text-[0.85rem] text-ink-faint">{failed ? S.loadFailed : S.loading}</p></>);
  const c = d.case;
  return (
    <>
      <NidaanHeader session={session} />
      <main className="mx-auto max-w-reading space-y-6 px-4 py-5 print:max-w-none print:p-0">
        <button type="button" onClick={() => print()}
          className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[0.82rem] font-semibold text-white print:hidden">
          <Printer size={14} aria-hidden /> {S.player.print}
        </button>
        <Facts c={c} version={d.version} />
        {c.steps.map((s, k) => (
          <section key={s.id} className="break-inside-avoid space-y-2 border-t border-line/15 pt-4">
            <p className="text-[0.72rem] font-semibold uppercase tracking-wide text-accent">{k + 1}. {S.phases[s.phase]}</p>
            <h2 className="text-[1rem] font-semibold text-ink">{s.title}</h2>
            <Narrative md={s.narrative_md} />
            <LocationStrip c={c} step={s} />
            <ul className="space-y-2">
              {c.references.filter((r) => s.evidence?.includes(r.ref_id)).map((r) => <RefItem key={r.ref_id} r={r} url={r.doc_id ? d.docs[r.doc_id] : undefined} />)}
            </ul>
          </section>
        ))}
        <Analysis c={c} />
        <Actions c={c} />
        <Lessons c={c} />
      </main>
    </>
  );
}

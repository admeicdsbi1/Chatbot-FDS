"use client";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import CasePlayer from "@/components/nidaan/CasePlayer";
import { getCase, listCases, NidaanError, useKept, useSession } from "@/lib/nidaan/api";
import { S } from "@/lib/nidaan/strings";
import type { CaseDetail, CaseSummary } from "@/lib/nidaan/types";

export default function CasePage() {
  const { id } = useParams<{ id: string }>();
  const caseId = decodeURIComponent(id);
  const session = useSession();
  const { v: all } = useKept<CaseSummary[]>("cases", listCases, !!session);
  const [full, setFull] = useState<CaseDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (!session) return;
    getCase(caseId).then(setFull).catch((e) => { setFailed(true); setGone(e instanceof NidaanError && e.status === 404); });
  }, [session, caseId]);

  // the list already holds the whole case: it opens from there, and the links to its photos and documents follow
  const listed = all?.find((x) => x.case.case_id === caseId);
  const d = useMemo<CaseDetail | null>(() => {
    if (gone) return null;
    if (!full) return listed ? { ...listed, status: "published", media: {}, docs: {} } : null;
    const same = listed && listed.version === full.version && listed.published_at === full.published_at;
    return same ? { ...full, case: listed.case } : full;   // the same object: the 3D view does not start again
  }, [full, listed, gone]);

  // for the viewer's "Related cases (n)": other published cases naming each part
  const related = useMemo(() => {
    if (!all) return undefined;
    const n: Record<string, number> = {};
    all.filter((x) => x.case.case_id !== caseId)
      .forEach((x) => new Set(x.case.parts.map((p) => p.part_id)).forEach((p) => (n[p] = (n[p] || 0) + 1)));
    return n;
  }, [all, caseId]);

  return (
    <>
      <NidaanHeader session={session} />
      <main className="mx-auto max-w-[96rem] px-4 py-5">
        {d ? <CasePlayer d={d} related={related} printHref={`/cases/${id}/print`} />
          : <p className="text-[0.85rem] text-ink-faint">{failed ? S.loadFailed : S.loading}</p>}
      </main>
    </>
  );
}

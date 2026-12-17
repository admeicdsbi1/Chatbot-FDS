"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import CasePlayer from "@/components/nidaan/CasePlayer";
import { getCase, listCases, useSession } from "@/lib/nidaan/api";
import { S } from "@/lib/nidaan/strings";
import type { CaseDetail } from "@/lib/nidaan/types";

export default function CasePage() {
  const { id } = useParams<{ id: string }>();
  const session = useSession();
  const [d, setD] = useState<CaseDetail | null>(null);
  const [related, setRelated] = useState<Record<string, number>>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!session) return;
    getCase(decodeURIComponent(id)).then(setD).catch(() => setFailed(true));
    // for the viewer's "Related cases (n)": other published cases naming each part
    listCases().then((all) => {
      const n: Record<string, number> = {};
      all.filter((x) => x.case.case_id !== decodeURIComponent(id))
        .forEach((x) => new Set(x.case.parts.map((p) => p.part_id)).forEach((p) => (n[p] = (n[p] || 0) + 1)));
      setRelated(n);
    }).catch(() => {});
  }, [session, id]);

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

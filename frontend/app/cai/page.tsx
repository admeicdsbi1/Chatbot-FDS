import type { Metadata } from "next";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import PageHead from "@/components/nidaan/PageHead";
import CaiExplorer from "@/components/nidaan/CaiExplorer";
import { CAI } from "@/lib/nidaan/cai-data";
import { S } from "@/lib/nidaan/strings";

export const metadata: Metadata = { title: `${S.cai.title} · ${S.app}` };

export default function CaiPage() {
  return (
    <>
      <NidaanHeader session={null} />
      <main className="mx-auto max-w-[96rem] space-y-5 px-4 py-5 print:p-0">
        <div className="print:hidden">
          <PageHead eyebrow={S.nav.cai} title={S.cai.title} lead={S.cai.intro}
            stats={[{ v: CAI.items.length, label: S.cai.count }, { v: CAI.items.filter((c) => c.cat === "A").length, label: S.cai.urgent }, { v: CAI.areas.length, label: S.cai.areas }]} />
        </div>
        <CaiExplorer data={CAI} />
      </main>
    </>
  );
}

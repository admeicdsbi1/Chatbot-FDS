import type { Metadata } from "next";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import PageHead from "@/components/nidaan/PageHead";
import { counts } from "@/lib/nidaan/home";
import TroubleshootExplorer from "@/components/nidaan/TroubleshootExplorer";
import raw from "@/data/troubleshoot.json";
import type { Troubleshoot } from "@/lib/nidaan/troubleshoot";
import { S } from "@/lib/nidaan/strings";

export const metadata: Metadata = { title: `${S.ts.title} · ${S.app}` };

const DATA = raw as unknown as Troubleshoot;

export default function TroubleshootPage() {
  const c = counts(DATA);
  return (
    <>
      <NidaanHeader session={null} />
      <main className="mx-auto max-w-[96rem] space-y-5 px-4 py-5">
        <PageHead eyebrow={S.nav.troubleshoot} title={S.ts.title} lead={S.ts.intro}
          stats={[{ v: c.tables, label: S.home.readout.tables }, { v: c.procedures, label: S.home.readout.procedures }, { v: c.scenes, label: S.home.readout.scenes }]} />
        <TroubleshootExplorer data={DATA} />
      </main>
    </>
  );
}

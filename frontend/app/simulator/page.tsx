import type { Metadata } from "next";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import PageHead from "@/components/nidaan/PageHead";
import { counts } from "@/lib/nidaan/home";
import FaultPractice from "@/components/nidaan/FaultPractice";
import raw from "@/data/troubleshoot.json";
import type { Troubleshoot } from "@/lib/nidaan/troubleshoot";
import { S } from "@/lib/nidaan/strings";

export const metadata: Metadata = { title: `${S.sim.title} · ${S.app}` };

const DATA = raw as unknown as Troubleshoot;

export default function SimulatorPage() {
  const c = counts(DATA);
  return (
    <>
      <NidaanHeader session={null} />
      <main className="mx-auto max-w-[96rem] space-y-5 px-4 py-5">
        <PageHead eyebrow={S.nav.practice} title={S.sim.title} lead={S.sim.intro} note={S.sim.note}
          stats={[{ v: c.faults, label: S.home.readout.faults }, { v: c.tables, label: S.home.readout.tables }]} />
        <FaultPractice data={DATA} />
      </main>
    </>
  );
}

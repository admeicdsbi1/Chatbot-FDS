import type { Metadata } from "next";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import FaultPractice from "@/components/nidaan/FaultPractice";
import raw from "@/data/troubleshoot.json";
import type { Troubleshoot } from "@/lib/nidaan/troubleshoot";
import { S } from "@/lib/nidaan/strings";

export const metadata: Metadata = { title: `${S.sim.title} · ${S.app}` };

const DATA = raw as unknown as Troubleshoot;

export default function SimulatorPage() {
  return (
    <>
      <NidaanHeader session={null} />
      <main className="mx-auto max-w-[96rem] space-y-5 px-4 py-5">
        <header className="max-w-3xl space-y-1">
          <h1 className="text-[1.25rem] font-semibold text-ink">{S.sim.title}</h1>
          <p className="text-[0.85rem] leading-relaxed text-ink-dim">{S.sim.intro}</p>
          <p className="text-[0.75rem] leading-relaxed text-ink-faint">{S.sim.note}</p>
        </header>
        <FaultPractice data={DATA} />
      </main>
    </>
  );
}

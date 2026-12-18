import type { Metadata } from "next";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import TroubleshootExplorer from "@/components/nidaan/TroubleshootExplorer";
import raw from "@/data/troubleshoot.json";
import type { Troubleshoot } from "@/lib/nidaan/troubleshoot";
import { S } from "@/lib/nidaan/strings";

export const metadata: Metadata = { title: `${S.ts.title} · ${S.app}` };

const DATA = raw as unknown as Troubleshoot;

export default function TroubleshootPage() {
  return (
    <>
      <NidaanHeader session={null} />
      <main className="mx-auto max-w-[96rem] space-y-5 px-4 py-5">
        <header className="max-w-3xl space-y-1">
          <h1 className="text-[1.25rem] font-semibold text-ink">{S.ts.title}</h1>
          <p className="text-[0.85rem] leading-relaxed text-ink-dim">{S.ts.intro}</p>
        </header>
        <TroubleshootExplorer data={DATA} />
      </main>
    </>
  );
}

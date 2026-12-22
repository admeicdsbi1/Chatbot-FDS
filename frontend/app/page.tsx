import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ArrowRight, Box, ClipboardList, Cpu, GraduationCap, Library, MessageSquare, ShieldCheck, Wrench } from "lucide-react";
import NidaanNav from "@/components/nidaan/NidaanNav";
import AskBox from "@/components/home/AskBox";
import HeroGlimpse from "@/components/home/HeroGlimpse";
import Readout from "@/components/home/Readout";
import { NidaanMark, TricolourRule, Wordmark } from "@/components/brand/Brand";
import { counts } from "@/lib/nidaan/home";
import { S } from "@/lib/nidaan/strings";

export const metadata: Metadata = { title: `${S.app} · ${S.home.line}` };

const H = S.home, M = H.modules, R = H.readout;

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // The chat lived here until 2026-12-22: old links (the 3D viewer's "Ask about this part", a case's
  // "Ask about this", bookmarks) carry ?ask= or ?case= and go on to it.
  const sp = await searchParams;
  if (sp.ask !== undefined || sp.case !== undefined) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) for (const x of [v].flat()) if (x !== undefined) q.append(k, x);
    redirect(`/ask?${q}`);
  }
  const c = counts();
  const modules = [
    { key: "ask", href: "/ask", icon: MessageSquare, ...M.ask, stat: "LHB · ICF · VB · Amrit Bharat · Metro" },
    { key: "troubleshoot", href: "/troubleshoot", icon: Wrench, ...M.troubleshoot, stat: `${c.tables} ${R.tables} · ${c.procedures} procedures` },
    { key: "practice", href: "/simulator", icon: GraduationCap, ...M.practice, stat: `${c.faults} ${R.faults}` },
    { key: "cases", href: "/cases", icon: ClipboardList, ...M.cases, stat: "Staff login" },
    { key: "components", href: "/parts", icon: Cpu, ...M.components, stat: `${c.cards} ${R.cards}` },
    { key: "coach3d", href: "/viewer/coach.html", icon: Box, ...M.coach3d, stat: "DTC · MC · TC · NDTC" },
    { key: "library", href: "/ask?library=1", icon: Library, ...M.library, stat: "PDFs open at the page" },
  ];

  return (
    <>
      <NidaanNav />
      <main className="mx-auto max-w-[96rem] px-3 sm:px-6">
        {/* hero */}
        <section className="grid items-center gap-6 py-6 sm:py-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10" data-hero>
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <NidaanMark size={52} />
              <Wordmark big />
            </div>
            <div className="space-y-2">
              <p className="font-display text-[1.35rem] font-semibold leading-snug text-ink sm:text-[1.6rem]">{H.line}</p>
              <p className="max-w-xl text-[0.92rem] leading-relaxed text-ink-dim">{H.lead}</p>
            </div>
            <AskBox />
          </div>
          <HeroGlimpse />
        </section>
        <TricolourRule className="mb-6 opacity-80" />

        <Readout items={[
          { key: "procedures", v: c.procedures, label: R.procedures },
          { key: "scenes", v: c.scenes, label: R.scenes },
          { key: "tables", v: c.tables, label: R.tables },
          { key: "cards", v: c.cards, label: R.cards },
        ]} />

        {/* modules */}
        <section className="py-8 sm:py-10" aria-labelledby="modules">
          <h2 id="modules" className="mb-4 font-mono text-[0.72rem] font-semibold uppercase tracking-[0.25em] text-glow">{H.modulesTitle}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {modules.map((m, k) => {
              const Icon = m.icon;
              return (
                <li key={m.key} className={k === 0 ? "sm:col-span-2 lg:col-span-1 lg:row-span-2" : ""}>
                  <a href={m.href} data-module={m.key} {...(m.href.endsWith(".html") ? { target: "_blank", rel: "noopener" } : {})}
                    className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-line/10 bg-bg-card/70 p-4 transition hover:-translate-y-0.5 hover:border-glow/50 hover:shadow-glow">
                    <span aria-hidden className="absolute -right-10 -top-10 h-28 w-28 rounded-full bg-glow/5 blur-2xl transition group-hover:bg-glow/15" />
                    <span className="grid h-10 w-10 place-items-center rounded-xl border border-glow/30 bg-glow/10 text-glow">
                      <Icon size={20} aria-hidden />
                    </span>
                    <h3 className="mt-3 font-display text-[1.05rem] font-semibold text-ink">{m.t}</h3>
                    <p className={`mt-1 text-[0.8rem] leading-snug text-ink-dim ${m.key === "ask" ? "" : "flex-1"}`}>{m.d}</p>
                    {m.key === "ask" && (
                      <div aria-hidden className="mt-4 hidden flex-1 flex-col justify-center gap-1.5 lg:flex">
                        <p className="ml-auto w-4/5 rounded-xl rounded-br-sm bg-glow/15 px-2.5 py-1.5 text-[0.72rem] text-ink">EP brake stuck on C5, traction prohibited</p>
                        <p className="w-11/12 rounded-xl rounded-bl-sm border border-line/10 bg-bg-sunken px-2.5 py-1.5 text-[0.72rem] text-ink-dim">Release the holding brake, then check the Min1 brake applied loop… <span className="text-glow">SMI p.9</span></p>
                      </div>
                    )}
                    {m.key === "troubleshoot" && (
                      <div aria-hidden className="mt-3 flex items-center gap-1.5 rounded-md bg-black/80 p-1.5">
                        <span className="flex-1 truncate bg-[#F5F500] px-1.5 py-0.5 font-mono text-[0.6rem] font-bold text-black">EP Brake stuck detected</span>
                        <span className="animate-pulse bg-[#F5F500] px-1.5 py-0.5 font-mono text-[0.6rem] font-bold text-[#1d3fd1]">Stuck Brake</span>
                      </div>
                    )}
                    <p className="mt-3 font-mono text-[0.66rem] uppercase tracking-[0.12em] text-ink-faint">{m.stat}</p>
                    <ArrowRight size={16} aria-hidden className="absolute right-4 top-5 text-ink-faint transition group-hover:translate-x-0.5 group-hover:text-glow" />
                  </a>
                </li>
              );
            })}
          </ul>
        </section>

        {/* the learning path */}
        <section className="pb-8 sm:pb-10" aria-labelledby="path">
          <h2 id="path" className="mb-4 font-mono text-[0.72rem] font-semibold uppercase tracking-[0.25em] text-glow">{H.pathTitle}</h2>
          <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {H.path.map((p, k) => (
              <li key={p.t}>
                <a href={p.href} data-path-step={k + 1}
                  className="group flex h-full items-center gap-3 rounded-2xl border border-line/10 bg-bg-card/50 p-3.5 transition hover:border-glow/50">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 border-saffron/80 font-mono text-[0.95rem] font-semibold text-saffron-ink">{k + 1}</span>
                  <span className="min-w-0">
                    <b className="block font-display text-[0.95rem] font-semibold text-ink">{p.t}</b>
                    <span className="block text-[0.75rem] text-ink-dim">{p.d}</span>
                  </span>
                  {k < H.path.length - 1 && <ArrowRight size={16} aria-hidden className="ml-auto hidden shrink-0 text-ink-faint lg:block" />}
                </a>
              </li>
            ))}
          </ol>
        </section>

        {/* trust, and where it is made */}
        <section className="mb-8 flex items-start gap-3 rounded-2xl border border-india-green/40 bg-india-green/10 p-4" data-trust>
          <ShieldCheck size={22} aria-hidden className="mt-0.5 shrink-0 text-accent-green" />
          <p className="text-[0.9rem] leading-relaxed text-ink">{H.trust}</p>
        </section>
      </main>
      <footer className="border-t border-line/10 py-6">
        <div className="mx-auto flex max-w-[96rem] flex-wrap items-center justify-between gap-3 px-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <NidaanMark size={24} />
            <span className="text-[0.8rem] text-ink-dim">{H.built}</span>
          </div>
          <span className="font-display text-[0.8rem] font-semibold uppercase tracking-[0.2em] text-saffron-ink">{H.by}</span>
        </div>
        <TricolourRule className="mx-auto mt-5 max-w-[96rem] !rounded-none" />
      </footer>
    </>
  );
}

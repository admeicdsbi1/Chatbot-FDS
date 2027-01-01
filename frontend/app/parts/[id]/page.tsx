import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Box, FolderOpen, Library, MessageSquare, Wrench } from "lucide-react";
import troubleIndex from "@/public/viewer/troubleshoot-index.json";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import ScheduleList from "@/components/nidaan/ScheduleList";
import { CARDS } from "@/lib/nidaan/cards-data";
import { CAI } from "@/lib/nidaan/cai-data";
import { askUrl, entryColumns, pageUrl, viewerUrl, type Doc } from "@/lib/nidaan/cards";
import { S } from "@/lib/nidaan/strings";
import { railDate } from "@/lib/dates";

// where the troubleshooting explorer opens for a part (ingest/build_troubleshoot.py)
const TROUBLE = troubleIndex as Record<string, string>;

// One static page per card; any other id is a 404.
export const dynamicParams = false;
export function generateStaticParams() {
  return Object.keys(CARDS.cards).map((id) => ({ id }));
}

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const c = CARDS.cards[decodeURIComponent((await params).id)];
  return { title: c ? `${c.short} (${c.id}) · ${S.cards.title} · ${S.app}` : S.cards.title };
}

function DocLink({ d, p, children }: { d?: Doc; p: number; children: React.ReactNode }) {
  const href = pageUrl(d, p);
  return href
    ? <a href={href} target="_blank" rel="noopener" className="text-accent hover:underline">{children}</a>
    : <>{children}</>;
}

/** One column of a troubleshooting row: its heading from the manual, then its steps. */
function Steps({ label, steps }: { label: string; steps: string[] }) {
  return (
    <div className="[&+&]:mt-1.5">
      <b className="text-ink-dim">{label}</b>
      {steps.length === 1 ? <p>{steps[0]}</p> : (
        <ul className="list-disc space-y-0.5 pl-4 marker:text-ink-faint">
          {steps.map((s, k) => <li key={k}>{s}</li>)}
        </ul>
      )}
    </div>
  );
}

function docLabel(d: Doc) {
  return [d.t, d.n, railDate(d.dt)].filter(Boolean).join(" · ");
}

const h2 = "font-mono text-[0.7rem] font-semibold uppercase tracking-[0.2em] text-glow";

export default async function CardPage({ params }: Params) {
  const c = CARDS.cards[decodeURIComponent((await params).id)];
  if (!c) notFound();
  const sched = CARDS.docs[CARDS.schedule_doc];
  const trouble = CARDS.docs[CARDS.trouble_doc];
  const cais = CAI.items.filter((x) => !x.view.near && x.view.part === c.id);
  const act = "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[0.8rem] font-medium transition";

  return (
    <>
      <NidaanHeader session={null} />
      <main className="mx-auto max-w-3xl space-y-7 px-4 py-5" data-card={c.id}>
        <header className="space-y-3">
          <Link href="/parts" className="text-[0.75rem] text-ink-faint hover:text-accent">← {S.cards.back}</Link>
          <div>
            <p className="font-mono text-[0.7rem] font-semibold uppercase tracking-[0.2em] text-glow">
              {c.id} · {S.cards.on} {c.coaches.join(", ")}
            </p>
            <h1 className="mt-0.5 font-display text-[1.6rem] font-semibold leading-tight text-ink sm:text-[1.9rem]">{c.short}</h1>
            {c.name.toLowerCase() !== c.short.toLowerCase() && <p className="mt-0.5 text-[0.85rem] text-ink-dim">{c.name}</p>}
          </div>
          <nav aria-label={S.cards.actions} className="flex flex-wrap gap-2">
            <a href={viewerUrl(c)} target="_blank" rel="noopener" className={`${act} bg-accent text-bg-panel hover:opacity-90`}>
              <Box size={15} aria-hidden /> {S.cards.show3d}</a>
            <Link href={askUrl(c)} className={`${act} border border-accent/40 text-accent hover:bg-accent/10`}>
              <MessageSquare size={15} aria-hidden /> {S.cards.ask}</Link>
            {TROUBLE[c.id] && (
              <Link href={`/troubleshoot#${TROUBLE[c.id]}`} data-trouble-link className={`${act} border border-line/20 text-ink-dim hover:text-accent`}>
                <Wrench size={15} aria-hidden /> {S.ts.nav}</Link>
            )}
            <Link href={`/cases?part=${encodeURIComponent(c.id)}`} className={`${act} border border-line/20 text-ink-dim hover:text-accent`}>
              <FolderOpen size={15} aria-hidden /> {S.cards.cases}</Link>
          </nav>
        </header>

        <section className="space-y-2">
          <h2 className={h2}>{S.cards.what}</h2>
          <p className="text-[0.95rem] leading-relaxed text-ink">{c.what}</p>
          <h2 className={`${h2} pt-3`}>{S.cards.how}</h2>
          <p className="text-[0.9rem] leading-relaxed text-ink">{c.how}</p>
          <p className="pt-1 text-[0.72rem] leading-relaxed text-ink-faint" data-basics-cite>
            {S.cards.basicsFrom}{" "}
            {c.cite.map((x, i) => (
              <span key={i}>
                {i > 0 && "; "}
                {x.s === "hb"
                  ? <>{CARDS.sources.hb.t}, {S.cards.handbookPages(x.p || [])}</>
                  : <>{CARDS.sources.wp.t}: <a href={x.u} target="_blank" rel="noopener" className="underline hover:text-accent">{x.a}</a></>}
              </span>
            ))}
            . {S.cards.basicsNote}
          </p>
        </section>

        {c.schedule.length > 0 && (
          <section className="space-y-2" id="schedule">
            <h2 className={h2}>{S.cards.schedule}</h2>
            <p className="text-[0.75rem] text-ink-faint">
              {S.cards.scheduleFrom} <DocLink d={sched} p={c.schedule[0].p}>{docLabel(sched)}</DocLink>
            </p>
            <ScheduleList groups={c.schedule} schedules={CARDS.schedules} definedAt={CARDS.schedules_p} doc={sched} />
          </section>
        )}

        {c.faults.length > 0 && (
          <section className="space-y-2" id="faults">
            <h2 className={h2}>{S.cards.faults}</h2>
            <p className="text-[0.75rem] text-ink-faint">
              {S.cards.faultsFrom} <DocLink d={trouble} p={c.faults[0].p}>{docLabel(trouble)}</DocLink>
            </p>
            {c.faults.map((t) => (
              <div key={t.sec} className="rounded-xl border border-line/15 bg-bg-card" data-faults={t.sec}>
                <h3 className="flex items-baseline gap-2 border-b border-line/10 px-3 py-2 text-[0.85rem] font-semibold text-ink">
                  <span className="flex-1">{t.sec}</span>
                  <DocLink d={trouble} p={t.p}><span className="text-[0.72rem] font-normal">{S.cards.page(t.p)}</span></DocLink>
                </h3>
                <ul className="divide-y divide-line/10">
                  {t.rows.map((r, i) => (
                    <li key={i}>
                      <details className="group px-3 py-2">
                        <summary className="cursor-pointer list-none text-[0.84rem] font-medium text-ink marker:hidden">
                          <span className="mr-1.5 inline-block text-ink-faint transition group-open:rotate-90">›</span>{r.f}
                        </summary>
                        <div className="mt-2 space-y-2 pl-4">
                          {r.c.map((e, j) => (
                            <div key={j} className="rounded-lg bg-bg-sunken px-3 py-2 text-[0.8rem] leading-relaxed">
                              {entryColumns(t.cols, e).map(([label, s]) => <Steps key={label} label={label} steps={s} />)}
                              {e.p !== t.p && <p className="mt-1 text-[0.7rem]"><DocLink d={trouble} p={e.p}>{S.cards.page(e.p)}</DocLink></p>}
                            </div>
                          ))}
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        )}

        {c.safety.length > 0 && (
          <section className="space-y-2" id="safety">
            <h2 className={h2}>{S.cards.safety}</h2>
            <ul className="space-y-2">
              {c.safety.map((s, i) => {
                const d = CARDS.docs[s.d];
                return (
                  <li key={i} data-doc={s.d}>
                    <a href={pageUrl(d, s.p)} target="_blank" rel="noopener"
                      className="block rounded-xl border border-line/15 bg-bg-card px-3 py-2 transition hover:border-accent/50">
                      <span className="block text-[0.85rem] font-medium text-ink">{s.x}</span>
                      <span className="block text-[0.72rem] text-ink-faint">
                        {docLabel(d)} · {S.cards.page(s.p)}
                        {d.draft && <span className="ml-1.5 rounded bg-accent-amber/15 px-1 text-accent-amber">{S.cards.draft}</span>}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {cais.length > 0 && (
          <section className="space-y-2" id="cai">
            <h2 className={h2}>{S.cai.onPart}</h2>
            <ul className="space-y-2">
              {cais.map((x) => (
                <li key={x.id}>
                  <Link href={`/cai#${x.id}`} data-cai-link={x.id}
                    className="block rounded-xl border border-line/15 bg-bg-card px-3 py-2 transition hover:border-accent/50">
                    <span className="block text-[0.85rem] font-medium text-ink">{x.title}</span>
                    <span className="block text-[0.72rem] text-ink-faint">{x.no} · {S.cai.cat[x.cat || "none"]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {c.library.documents > 0 && (
          <p>
            <a href={viewerUrl(c)} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 text-[0.8rem] text-accent hover:underline">
              <Library size={15} aria-hidden /> {S.cards.library(c.library.documents)}</a>
          </p>
        )}

        <footer className="border-t border-line/10 pt-3 text-[0.7rem] leading-relaxed text-ink-faint">
          {CARDS.sources.hb.t}: {CARDS.sources.hb.note}{" "}
          {S.cards.licence} <a href={CARDS.sources.wp.lu} target="_blank" rel="noopener" className="underline">{CARDS.sources.wp.lic}</a>.
        </footer>
      </main>
    </>
  );
}

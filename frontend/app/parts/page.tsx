import type { Metadata } from "next";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import { CARDS } from "@/lib/nidaan/cards-data";
import { LAYERS } from "@/lib/nidaan/cards";
import { S } from "@/lib/nidaan/strings";

export const metadata: Metadata = { title: `${S.cards.title} · ${S.app}` };

export default function CardsIndex() {
  const cards = Object.values(CARDS.cards);
  const layers = [...new Set(cards.map((c) => c.layer))].sort();
  return (
    <>
      <NidaanHeader session={null} />
      <main className="mx-auto max-w-[96rem] space-y-6 px-4 py-5">
        <header className="max-w-3xl space-y-1">
          <h1 className="text-[1.25rem] font-semibold text-ink">{S.cards.title}</h1>
          <p className="text-[0.85rem] leading-relaxed text-ink-dim">{S.cards.intro}</p>
        </header>
        {layers.map((l) => (
          <section key={l} className="space-y-2">
            <h2 className="text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-accent">{LAYERS[l] || l}</h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {cards.filter((c) => c.layer === l).map((c) => {
                const items = c.schedule.reduce((n, g) => n + g.items.length, 0);
                const faults = c.faults.reduce((n, t) => n + t.rows.length, 0);
                return (
                  <li key={c.id}>
                    <a href={`/parts/${encodeURIComponent(c.id)}`} data-card-link={c.id}
                      className="block h-full rounded-2xl border border-line/15 bg-bg-card p-4 transition hover:border-accent/50 hover:shadow-glow">
                      <p className="font-mono text-[0.7rem] text-ink-faint">{c.id} · {c.coaches.join(", ")}</p>
                      <h3 className="mt-0.5 text-[0.98rem] font-semibold text-ink">{c.short}</h3>
                      <p className="mt-1 line-clamp-2 text-[0.78rem] leading-snug text-ink-dim">{c.what}</p>
                      <p className="mt-2 flex flex-wrap gap-x-3 text-[0.7rem] text-ink-faint">
                        {items > 0 && <span>{S.cards.items(items)}</span>}
                        {faults > 0 && <span>{S.cards.faultCount(faults)}</span>}
                        {c.safety.length > 0 && <span>{S.cards.instrCount(c.safety.length)}</span>}
                      </p>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </main>
    </>
  );
}

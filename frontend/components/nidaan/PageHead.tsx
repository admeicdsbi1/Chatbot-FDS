import { TricolourRule } from "@/components/brand/Brand";

/**
 * The head of every Nidaan module page: the module's name as a mono eyebrow, the title in the display
 * face, one line on what the page is for, and an optional count readout (numbers from the page's data,
 * never typed in). Server-safe: no hooks.
 */
export default function PageHead({ eyebrow, title, lead, note, stats, children }: {
  eyebrow: string;
  title: string;
  lead?: React.ReactNode;
  note?: React.ReactNode;
  stats?: { v: number | string; label: string }[];
  children?: React.ReactNode;
}) {
  return (
    <header className="relative space-y-2.5 pb-1" data-page-head>
      <p className="font-mono text-[0.68rem] font-semibold uppercase tracking-[0.25em] text-glow">{eyebrow}</p>
      <h1 className="font-display text-[1.55rem] font-semibold leading-tight text-ink sm:text-[1.9rem]">{title}</h1>
      <TricolourRule className="!w-20" />
      {lead && <p className="max-w-3xl text-[0.88rem] leading-relaxed text-ink-dim">{lead}</p>}
      {note && <p className="max-w-3xl text-[0.75rem] leading-relaxed text-ink-faint">{note}</p>}
      {stats && stats.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto pt-1 [scrollbar-width:none] sm:flex-wrap" data-page-stats>
          {stats.map((s) => (
            <li key={s.label} className="shrink-0 whitespace-nowrap rounded-lg border border-glow/20 bg-bg-card/70 px-2.5 py-1 font-mono text-[0.66rem] uppercase tracking-[0.12em] text-ink-dim">
              <b className="mr-1.5 text-[0.86rem] font-semibold text-glow">{typeof s.v === "number" ? s.v.toLocaleString("en-IN") : s.v}</b>{s.label}
            </li>
          ))}
        </ul>
      )}
      {children}
    </header>
  );
}

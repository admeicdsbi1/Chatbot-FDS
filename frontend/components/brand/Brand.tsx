import { S } from "@/lib/nidaan/strings";

/** The Nidaan mark: a diagnostic lens with a pulse running through it. Original; no railway emblem. */
export function NidaanMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden className={className}>
      <circle cx="16" cy="16" r="12.5" stroke="rgb(var(--glow))" strokeWidth="2" />
      <circle cx="16" cy="16" r="15" stroke="rgb(var(--glow) / 0.25)" strokeWidth="1" />
      <polyline points="5,17 10.5,17 13,11 16.5,22.5 19.5,9 21.5,17 27,17" stroke="rgb(var(--saffron))"
        strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** NIDAAN · निदान, in the viewer's display type. */
export function Wordmark({ big = false }: { big?: boolean }) {
  return (
    <span className="flex items-baseline gap-2 leading-none">
      <b className={`font-display font-bold tracking-[0.18em] text-ink ${big ? "text-[2.6rem] sm:text-[3.4rem]" : "text-[1.05rem]"}`}>NIDAAN</b>
      <span lang="hi" className={`font-semibold text-saffron-ink ${big ? "text-[1.6rem] sm:text-[2rem]" : "text-[0.95rem]"}`}>{S.home.devanagari}</span>
    </span>
  );
}

/** A thin saffron · white · green rule. */
export function TricolourRule({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden className={`flex h-[3px] w-full overflow-hidden rounded-full ${className}`}>
      <span className="flex-1 bg-saffron" />
      <span className="flex-1 bg-[rgb(var(--tri-white))]" />
      <span className="flex-1 bg-india-green" />
    </div>
  );
}

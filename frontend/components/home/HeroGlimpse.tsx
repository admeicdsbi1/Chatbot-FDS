"use client";
import { useEffect, useState } from "react";
import { Box, ArrowUpRight } from "lucide-react";
import hero from "@/data/hero.json";
import { S } from "@/lib/nidaan/strings";

type View = { id: string; title: string; q: string; callouts: { code: string; label: string; x: number; y: number }[] };
const VIEWS = hero.views as View[];
const STAY = 7000;   // ms on each view

/** The viewer at a view, or at one part of it (its coach, that part). */
export const viewerAt = (v: View, part?: string) => {
  const coach = new URLSearchParams(v.q).get("coach");
  return `/viewer/coach.html?${part ? `coach=${coach}&part=${part}` : v.q}`;
};

/**
 * The landing's 3D glimpse: still renders of Nidaan's own 3D coach (scripts/capture-hero.mjs), not live
 * 3D, so the page loads no WebGL. The views take turns with a slow push in; callouts mark parts and open
 * the viewer at them; anywhere else opens the viewer at the view shown. Still under reduced motion.
 */
export default function HeroGlimpse() {
  const [i, setI] = useState(0);
  const [still, setStill] = useState(false);
  useEffect(() => {
    const rm = matchMedia("(prefers-reduced-motion: reduce)");
    setStill(rm.matches);
    if (rm.matches) return;
    const t = setInterval(() => setI((n) => (n + 1) % VIEWS.length), STAY);
    return () => clearInterval(t);
  }, []);
  const v = VIEWS[i];

  return (
    <div className="relative aspect-[16/10] w-full overflow-hidden rounded-3xl border border-glow/25 bg-[#03070f] shadow-[0_0_60px_rgb(var(--glow)/0.15)]"
      data-glimpse={v.id} data-still={still || undefined}>
      {VIEWS.map((w, k) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={w.id} src={`/hero/${w.id}.webp`} srcSet={`/hero/${w.id}-sm.webp 800w, /hero/${w.id}.webp 1600w`}
          sizes="(min-width: 1024px) 55vw, 100vw" alt={k === i ? `${S.home.glimpse}: ${w.title}` : ""} aria-hidden={k !== i}
          loading={k === 0 ? "eager" : "lazy"} fetchPriority={k === 0 ? "high" : "low"} data-glimpse-img={w.id}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-[1200ms] ${k === i ? "opacity-100" : "opacity-0"} ${k === i && !still ? "animate-drift" : ""}`} />
      ))}

      {/* the whole picture opens the viewer where it is */}
      <a href={viewerAt(v)} target="_blank" rel="noopener" aria-label={`${S.home.open3d}: ${v.title}`} className="absolute inset-0" data-glimpse-open />

      {/* HUD: corner brackets and a slow scan line */}
      <div aria-hidden className="pointer-events-none absolute inset-3 sm:inset-4">
        {["left-0 top-0 border-l-2 border-t-2", "right-0 top-0 border-r-2 border-t-2", "bottom-0 left-0 border-b-2 border-l-2", "bottom-0 right-0 border-b-2 border-r-2"].map((c) => (
          <span key={c} className={`absolute h-5 w-5 border-glow/70 ${c}`} />
        ))}
      </div>
      {!still && <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-1/3 animate-scan bg-gradient-to-r from-transparent via-glow/[0.06] to-transparent" />}

      {/* callouts: a dot on the part and its label, each opening the viewer at that part */}
      {v.callouts.map((c, k) => (
        <a key={`${v.id}-${c.code}`} href={viewerAt(v, c.code)} target="_blank" rel="noopener" data-callout={c.code}
          style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, animationDelay: `${0.4 + k * 0.25}s` }}
          className="group absolute -translate-x-1/2 -translate-y-1/2 animate-floatUp [animation-fill-mode:both]">
          <span className="relative block h-3.5 w-3.5 rounded-full border-2 border-glow bg-glow/30 shadow-[0_0_12px_rgb(var(--glow))]">
            <span className="absolute inset-0 animate-ping rounded-full bg-glow/40" />
          </span>
          {/* past three quarters of the width the label hangs to the left, so it is never cut off */}
          <span className={`absolute bottom-3 hidden whitespace-nowrap border-b border-glow/60 pb-1 sm:block ${c.x > 0.75 ? "right-3 border-r pr-2" : "left-3 border-l pl-2"}`}>
            <span className="rounded bg-[#03070f]/80 px-1.5 py-0.5 font-mono text-[0.68rem] font-medium uppercase tracking-wider text-[#a5f3fc] group-hover:text-white">
              {c.label}
            </span>
          </span>
        </a>
      ))}

      {/* the view's name, the view switcher and the way into the viewer */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-[#03070f]/90 to-transparent p-3 pt-10 sm:p-4 sm:pt-12">
        <div className="pointer-events-auto">
          <p className="hidden font-mono text-[0.65rem] uppercase tracking-[0.2em] text-[#67e8f9] sm:block">3D · {v.title}</p>
          <div className="mt-1.5 flex gap-1.5" role="tablist" aria-label={S.home.glimpse}>
            {VIEWS.map((w, k) => (
              <button key={w.id} type="button" role="tab" aria-selected={k === i} aria-label={w.title} onClick={() => setI(k)}
                className={`h-1.5 rounded-full transition-all ${k === i ? "w-6 bg-[#22d3ee]" : "w-3 bg-white/35 hover:bg-white/60"}`} />
            ))}
          </div>
        </div>
        <a href={viewerAt(v)} target="_blank" rel="noopener" data-glimpse-button
          className="pointer-events-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#22d3ee]/50 bg-[#03070f]/70 px-3 py-2 font-display text-[0.8rem] font-semibold text-[#e0f7ff] backdrop-blur transition hover:bg-[#22d3ee]/15">
          <Box size={15} aria-hidden /> {S.home.open3d} <ArrowUpRight size={14} aria-hidden />
        </a>
      </div>
    </div>
  );
}

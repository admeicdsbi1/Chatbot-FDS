"use client";
import { ArrowLeft, Box, LogOut } from "lucide-react";
import { logout, type Session } from "@/lib/nidaan/api";
import { S } from "@/lib/nidaan/strings";

export default function NidaanHeader({ session }: { session: Session | null }) {
  const link = "rounded-lg px-2.5 py-1.5 text-[0.82rem] text-ink-dim transition hover:bg-line/5 hover:text-accent";
  return (
    <header className="sticky top-0 z-30 border-b border-line/15 bg-bg-panel/95 backdrop-blur print:hidden">
      {/* one row; on a phone it scrolls sideways rather than wrapping over the page */}
      <div className="mx-auto flex max-w-[96rem] items-center gap-1 overflow-x-auto whitespace-nowrap px-4 py-2 [scrollbar-width:none]">
        <a href="/cases" className="mr-3 flex shrink-0 items-baseline gap-2">
          <b className="text-[1.05rem] text-accent">{S.app}</b>
          <span className="hidden text-[0.75rem] text-ink-faint sm:inline">{S.tagline}</span>
        </a>
        <a href="/cases" className={link}>{S.library}</a>
        <a href="/parts" className={link}>{S.cards.nav}</a>
        <a href="/troubleshoot" className={link}>{S.ts.nav}</a>
        <a href="/simulator" className={link}>{S.sim.nav}</a>
        <a href="/viewer/coach.html" target="_blank" rel="noopener" className={`${link} flex items-center gap-1`}>
          <Box size={14} aria-hidden /> {S.coach3d}
        </a>
        {session?.role === "admin" && <a href="/admin/cases" className={link}>{S.admin}</a>}
        {session?.role === "admin" && <a href="/review" className={link}>{S.rev.nav}</a>}
        <span className="flex-1" />
        <a href="/" className={`${link} flex items-center gap-1`}><ArrowLeft size={14} aria-hidden /> {S.backToChat}</a>
        {session && (
          <button type="button" onClick={logout} className={`${link} flex items-center gap-1`}>
            <LogOut size={14} aria-hidden /> {S.logout}
          </button>
        )}
      </div>
    </header>
  );
}

"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, MessageSquare } from "lucide-react";
import { S } from "@/lib/nidaan/strings";

const H = S.home;

/** The landing's question box: the question opens the chat at /ask and is sent at once. */
export default function AskBox() {
  const [q, setQ] = useState("");
  const router = useRouter();
  const go = (x: string) => router.push(`/ask?ask=${encodeURIComponent(x.trim().slice(0, 500))}&send=1`);
  return (
    <div className="space-y-2.5">
      <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) go(q); }} data-home-ask
        className="flex items-center gap-2 rounded-2xl border border-glow/30 bg-bg-card/80 p-1.5 pl-3.5 shadow-glow backdrop-blur focus-within:border-glow/70">
        <MessageSquare size={18} aria-hidden className="shrink-0 text-glow" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={H.askPlaceholder} aria-label={H.askPlaceholder}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-[0.95rem] text-ink placeholder:text-ink-faint focus:outline-none" />
        <button type="submit" disabled={!q.trim()}
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-saffron px-4 font-display text-[0.9rem] font-semibold text-[#0d1726] transition hover:brightness-110 disabled:opacity-50">
          {H.askSend} <ArrowRight size={16} aria-hidden />
        </button>
      </form>
      <div className="flex flex-wrap gap-1.5">
        {H.examples.map((x) => (
          <button key={x} type="button" onClick={() => go(x)} data-home-example
            className="rounded-full border border-line/15 bg-bg-card/60 px-3 py-1.5 text-[0.78rem] text-ink-dim transition hover:border-glow/50 hover:text-glow">
            {x}
          </button>
        ))}
      </div>
    </div>
  );
}

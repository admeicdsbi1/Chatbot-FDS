"use client";
import { useEffect, useState } from "react";
import { fetchHealth } from "@/lib/api";
import { S } from "@/lib/nidaan/strings";

const R = S.home.readout;

/** The landing's readout strip, like the driver display: the knowledge base's size from the API, the
 *  rest counted from the data files by the page. Swipes sideways on a phone. */
export default function Readout({ items }: { items: { v: number; label: string; key: string }[] }) {
  // undefined while the API answers ("—"), null when it cannot be reached: then those two are left out
  // rather than shown empty (the free server can be asleep).
  const [kb, setKb] = useState<{ docs?: number; chunks?: number } | null | undefined>(undefined);
  useEffect(() => {
    fetchHealth().then((h) => setKb(h ? { docs: h.documents, chunks: h.chunks } : null)).catch(() => setKb(null));
  }, []);
  const all = [
    ...(kb === null ? [] : [
      { key: "docs", v: kb?.docs, label: R.docs },
      { key: "passages", v: kb?.chunks, label: R.passages },
    ]),
    ...items,
  ];
  return (
    <ul className={`-mx-3 flex snap-x gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:px-0 ${all.length > 4 ? "sm:grid-cols-3 lg:grid-cols-6" : "sm:grid-cols-2 lg:grid-cols-4"}`} data-readout>
      {all.map((x) => (
        <li key={x.key} data-readout-item={x.key} data-value={x.v ?? ""}
          className="relative min-w-[9.5rem] shrink-0 snap-start overflow-hidden rounded-xl border border-glow/20 bg-bg-card/70 px-3.5 py-2.5">
          <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-glow/70" />
          <b className="block font-mono text-[1.45rem] font-semibold leading-tight text-glow">{x.v === undefined ? "—" : x.v.toLocaleString("en-IN")}</b>
          <span className="block font-mono text-[0.66rem] uppercase tracking-[0.12em] text-ink-dim">{x.label}</span>
        </li>
      ))}
    </ul>
  );
}

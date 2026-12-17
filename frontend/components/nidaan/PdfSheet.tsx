"use client";
import { useEffect } from "react";
import { ExternalLink, X } from "lucide-react";
import { S } from "@/lib/nidaan/strings";

export type Sheet = { url: string; page?: number; title: string };

/** A PDF opened at its cited page, beside the case. The browser's own PDF viewer reads
 *  #page=N; phones that cannot show a PDF inline get the new-tab link. */
export default function PdfSheet({ sheet, onClose }: { sheet: Sheet; onClose: () => void }) {
  const src = sheet.page ? `${sheet.url}#page=${sheet.page}` : sheet.url;
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={sheet.title} className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <div className="flex h-full w-full max-w-3xl flex-col bg-bg-panel shadow-rail" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line/15 px-3 py-2">
          <p className="min-w-0 flex-1 truncate text-[0.85rem] font-semibold text-ink">
            {sheet.title}{sheet.page ? ` · ${S.player.openAt(sheet.page)}` : ""}
          </p>
          <a href={src} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[0.78rem] text-accent">
            <ExternalLink size={13} aria-hidden /> {S.player.openNewTab}
          </a>
          <button type="button" onClick={onClose} aria-label={S.player.close} className="rounded p-1 text-ink-dim hover:bg-line/10"><X size={16} /></button>
        </div>
        <iframe key={src} src={src} title={sheet.title} className="w-full flex-1" />
      </div>
    </div>
  );
}

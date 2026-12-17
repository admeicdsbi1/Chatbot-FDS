"use client";
import { useState } from "react";
import { FileText } from "lucide-react";
import Markdown from "./Markdown";
import PdfSheet, { type Sheet } from "./nidaan/PdfSheet";
import { S } from "@/lib/nidaan/strings";
import type { SourceRef } from "@/lib/types";

/**
 * Citations as scannable cards rather than one markdown blob.
 *
 * A maintenance user checks the source before acting on a value, so the things
 * that decide whether they trust it — which document, which clause, which page,
 * which letter number and date, which coach it applies to — each get their own
 * slot. A PDF opens in a side sheet at the cited page (the backend deep-links
 * the R2 URL with #page=N); a Nidaan case study opens its case page.
 *
 * Falls back to the legacy markdown string when `sources_list` is absent, so an
 * answer restored from an older saved thread still renders.
 */
export default function SourceList({
  sources,
  sourcesList,
}: {
  sources?: string;
  sourcesList?: SourceRef[];
}) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  if (sourcesList && sourcesList.length > 0) {
    return (
      <>
      <ul className="mt-2 flex flex-col gap-1.5">
        {sourcesList.map((s, i) => {
          const loc = [
            s.clause ? `Clause ${s.clause}` : "",
            s.section || "",
            s.page
              ? s.printed_page && String(s.printed_page) !== String(s.page)
                ? `p.${s.printed_page} (PDF p.${s.page})`
                : `p.${s.page}`
              : "",
          ]
            .filter(Boolean)
            .join(" · ");
          const [pdf, page] = s.url.split("#page=");
          const isCase = s.url.startsWith("/");   // a Nidaan case page, not a PDF
          const Tag = !s.url ? "div" : isCase ? "a" : "button";
          return (
            <li key={`${s.doc_id}-${i}`}>
              <Tag
                {...(!s.url ? {}
                  : isCase ? { href: s.url, target: "_top" }
                  : { type: "button" as const, onClick: () => setSheet({ url: pdf, page: page ? +page : undefined, title: s.title }) })}
                className={`group flex w-full gap-2.5 rounded-xl border border-line/15 bg-bg-sunken px-3 py-2 text-left transition ${
                  s.url ? "hover:border-accent/50 hover:bg-accent/5" : ""
                }`}
              >
                <FileText
                  size={15}
                  className="mt-0.5 shrink-0 text-accent"
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[0.82rem] font-semibold leading-snug text-ink">
                    {s.title}
                  </p>
                  {loc && (
                    <p className="mt-0.5 text-[0.75rem] leading-snug text-ink-dim">
                      {loc}
                    </p>
                  )}
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.72rem] text-ink-faint">
                    {s.ref && <span>{s.ref}</span>}
                    {s.coach_type
                      .filter((c) => c && c !== "common")
                      .map((c) => (
                        <span
                          key={c}
                          className="rounded border border-line/20 px-1 py-px text-[0.68rem] font-medium"
                        >
                          {c}
                        </span>
                      ))}
                    {s.oem && (
                      <span className="rounded border border-line/20 px-1 py-px text-[0.68rem] font-medium">
                        {s.oem}
                      </span>
                    )}
                    {s.superseded_by && (
                      <span
                        className="rounded border border-accent-amber/45 bg-accent-amber/10 px-1 py-px text-[0.68rem] font-medium text-accent-amber"
                        title={`Superseded by ${s.superseded_by}`}
                      >
                        Superseded
                      </span>
                    )}
                    {s.status === "draft" && (
                      <span
                        className="rounded border border-accent-amber/45 bg-accent-amber/10 px-1 py-px text-[0.68rem] font-medium text-accent-amber"
                        title="The source labels this content a draft"
                      >
                        Draft
                      </span>
                    )}
                  </p>
                </div>
                {s.url && (
                  <span className="mt-0.5 shrink-0 whitespace-nowrap text-[0.72rem] font-medium text-accent">
                    {isCase ? S.chat.open : page ? S.chat.openAt(page) : S.chat.open}
                  </span>
                )}
              </Tag>
            </li>
          );
        })}
      </ul>
      {sheet && <PdfSheet sheet={sheet} onClose={() => setSheet(null)} />}
      </>
    );
  }

  if (!sources) return null;
  return (
    <div className="answer-md mt-2 rounded-xl border border-line/15 bg-bg-sunken px-3 py-2 text-[0.8rem] text-ink-dim">
      <Markdown>{sources}</Markdown>
    </div>
  );
}

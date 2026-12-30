"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Upload } from "lucide-react";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import PageHead from "@/components/nidaan/PageHead";
import CasePlayer from "@/components/nidaan/CasePlayer";
import { deleteDraft, getCase, listVersions, NidaanError, publishCase, unpublishCase, uploadCase, useSession } from "@/lib/nidaan/api";
import { S } from "@/lib/nidaan/strings";
import type { CaseDetail, Problem, VersionRow } from "@/lib/nidaan/types";

export default function AdminCasesPage() {
  const session = useSession();
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [blockers, setBlockers] = useState<Problem[]>([]);
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<CaseDetail | null>(null);
  const isAdmin = session?.role === "admin";

  const refresh = () => listVersions().then(setVersions).catch(() => {});
  useEffect(() => { if (isAdmin) refresh(); }, [isAdmin]);

  function reset() { setProblems([]); setBlockers([]); setNote(""); setPreview(null); }

  async function send(file: File) {
    reset();
    setBusy(true);
    try {
      const r = await uploadCase(file);
      setNote(S.adm.saved(r.case_id, r.version));
      setPreview(await getCase(r.case_id, r.version));
      refresh();
    } catch (e) {
      if (e instanceof NidaanError && e.problems.length) setProblems(e.problems);
      else setNote(S.loadFailed);
    } finally {
      setBusy(false);
    }
  }

  async function open(id: string, v: number) {
    reset();
    setPreview(await getCase(id, v));
    scrollTo({ top: 0 });
  }

  async function publish(id: string, v: number) {
    setProblems([]);
    try {
      await publishCase(id, v);
      setNote(S.adm.published);
      setBlockers([]);
      if (preview?.case.case_id === id && preview.version === v) setPreview({ ...preview, status: "published" });
      refresh();
    } catch (e) {
      if (e instanceof NidaanError && e.problems.length) setBlockers(e.problems);
      else setNote(S.loadFailed);
    }
  }

  async function unpublish(id: string, v: number) {
    try {
      await unpublishCase(id, v);
      setNote(S.adm.unpublished);
      if (preview?.case.case_id === id && preview.version === v) setPreview({ ...preview, status: "draft" });
      refresh();
    } catch {
      setNote(S.loadFailed);
    }
  }

  async function remove(id: string, v: number) {
    if (!confirm(S.adm.removeAsk(id, v))) return;
    try {
      await deleteDraft(id, v);
      if (preview?.case.case_id === id && preview.version === v) reset();
      setNote(S.adm.removed(id, v));
    } catch {
      setNote(S.loadFailed);
    }
    refresh();
  }

  if (session && !isAdmin)
    return (<><NidaanHeader session={session} />
      <p className="p-5 text-[0.85rem] text-ink-dim">{S.adm.notAdmin} <Link className="text-accent underline" href="/login?next=/admin/cases">{S.login.submit}</Link></p></>);

  return (
    <>
      <NidaanHeader session={session} />
      <main className="mx-auto max-w-[96rem] space-y-5 px-4 py-5">
        <PageHead eyebrow={S.nav.cases} title={S.adm.title} />
        <label
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) send(f); }}
          className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-8 text-center transition ${
            drag ? "border-accent bg-accent/5" : "border-line/25"}`}>
          <Upload size={22} className="text-accent" aria-hidden />
          <span className="text-[0.88rem] text-ink">{busy ? S.adm.uploading : S.adm.drop}</span>
          <span className="rounded-lg border border-accent/40 px-3 py-1 text-[0.8rem] font-medium text-accent">{S.adm.choose}</span>
          <input type="file" accept=".json,.zip,application/json,application/zip" className="sr-only" disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) send(f); }} />
        </label>

        {problems.length > 0 && <ProblemList title={S.adm.errors(problems.length)} items={problems} />}
        {note && <p role="status" className="text-[0.85rem] font-medium text-accent-green">{note}</p>}
        {blockers.length > 0 && <ProblemList title={S.adm.blockers} items={blockers} />}

        {preview && (
          <section className="space-y-3 rounded-2xl border border-accent/30 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <b className="text-[0.85rem] text-ink">{S.adm.preview}</b>
              <span className="text-[0.8rem] text-ink-faint">
                {preview.case.case_id} v{preview.version} · {preview.status === "published" ? S.adm.live : S.adm.draft}
              </span>
              <span className="flex-1" />
              {preview.status !== "published" && (
                <button type="button" onClick={() => publish(preview.case.case_id, preview.version)} disabled={blockers.length > 0}
                  className="rounded-lg bg-accent px-3 py-1.5 text-[0.82rem] font-semibold text-white disabled:opacity-50">
                  {S.adm.publish}
                </button>
              )}
            </div>
            <CasePlayer d={preview} />
          </section>
        )}

        <section>
          <h2 className="mb-2 font-mono text-[0.7rem] font-semibold uppercase tracking-[0.2em] text-glow">{S.adm.versions}</h2>
          <div className="md-table-wrap scroll-area">
            <table className="w-full text-left text-[0.8rem]">
              <tbody>
                {versions.map((v) => (
                  <tr key={v.id + v.version} className="border-t border-line/10 text-ink-dim">
                    <td className="py-1.5 pr-3 font-medium text-ink">{v.id}</td>
                    <td className="pr-3">v{v.version}</td>
                    <td className="pr-3">{v.status === "published" ? S.adm.live : S.adm.draft}</td>
                    <td className="pr-3">{S.adm.by} {v.created_by}</td>
                    <td className="pr-3">{v.published_at || ""}</td>
                    <td className="space-x-2 whitespace-nowrap">
                      <button type="button" onClick={() => open(v.id, v.version)} className="text-accent underline">{S.adm.preview}</button>
                      {v.status !== "published" ? (
                        <>
                          <button type="button" onClick={() => publish(v.id, v.version)} className="text-accent underline">{S.adm.publish}</button>
                          <button type="button" onClick={() => remove(v.id, v.version)} className="text-accent-red underline">{S.adm.remove}</button>
                        </>
                      ) : (
                        <button type="button" onClick={() => unpublish(v.id, v.version)} className="text-accent-red underline">{S.adm.unpublish}</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </>
  );
}

function ProblemList({ title, items }: { title: string; items: Problem[] }) {
  return (
    <section role="alert" className="rounded-xl border border-accent-red/40 bg-accent-red/5 p-3">
      <p className="text-[0.85rem] font-semibold text-accent-red">{title}</p>
      <ul className="mt-1.5 space-y-1 text-[0.8rem]">
        {items.map((p, i) => (
          <li key={i}><code className="mr-2 rounded bg-bg-sunken px-1 text-[0.75rem] text-ink-faint">{p.path}</code><span className="text-ink">{p.message}</span></li>
        ))}
      </ul>
    </section>
  );
}

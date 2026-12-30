"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Camera, CloudOff, Film, Loader2, UploadCloud, X } from "lucide-react";
import NidaanHeader from "./NidaanHeader";
import PageHead from "./PageHead";
import { useSession } from "@/lib/nidaan/api";
import { pageUrl } from "@/lib/nidaan/cards";
import { enqueue, flush, pending, type Op } from "@/lib/nidaan/outbox";
import {
  AREAS, COACHES, EMPTY, MAX_VIDEO, PLACES, listAnswers, reviewItems, shrink,
  type Answer, type Area, type Media, type MediaKind, type ReviewItem, type Saved,
} from "@/lib/nidaan/review";
import { S } from "@/lib/nidaan/strings";
import type { Troubleshoot } from "@/lib/nidaan/troubleshoot";

const CACHE = "cma.v1.nidaan.review";   // the last answers seen, to show them with no network
type Filter = "open" | "answered" | "all";
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);

export default function SiteReview({ data }: { data: Troubleshoot }) {
  const session = useSession();
  const isAdmin = session?.role === "admin";
  const items = useMemo(() => reviewItems(data), [data]);
  const [server, setServer] = useState<Record<string, Saved>>({});
  const [queue, setQueue] = useState<Op[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: string[] } | null>(null);
  const [filter, setFilter] = useState<Filter>("open");
  const [area, setArea] = useState<Area | "all">("all");
  const [how, setHow] = useState<"words" | "photo" | null>(null);

  const reload = useCallback(async () => {
    setQueue(await pending().catch(() => []));
    try {
      const a = await listAnswers();
      setServer(a);
      try { localStorage.setItem(CACHE, JSON.stringify(a)); } catch { /* storage full */ }
    } catch {
      try { setServer(JSON.parse(localStorage.getItem(CACHE) || "{}")); } catch { /* none */ }
    }
  }, []);

  const send = useCallback(async () => {
    setBusy(true);
    try {
      const r = await flush();
      const left = await pending();
      setMsg(r.refused.length ? { text: S.rev.refused, bad: r.refused } : left.length ? { text: S.rev.offline } : r.sent ? { text: S.rev.sentAll } : null);
    } catch {
      setMsg({ text: S.rev.offline });
    } finally {
      setBusy(false);
      await reload();
    }
  }, [reload]);

  useEffect(() => {
    if (!isAdmin) return;
    send();
    addEventListener("online", send);
    return () => removeEventListener("online", send);
  }, [isAdmin, send]);
  useEffect(() => {   // keep trying while something waits
    if (!isAdmin || !queue.length) return;
    const t = setInterval(() => { if (navigator.onLine) send(); }, 30_000);
    return () => clearInterval(t);
  }, [isAdmin, queue.length, send]);

  const put = useCallback(async (o: Parameters<typeof enqueue>[0]) => {
    await enqueue(o);
    setQueue(await pending());
    send();
  }, [send]);

  if (session && !isAdmin)
    return (<><NidaanHeader session={session} />
      <p className="p-5 text-[0.85rem] text-ink-dim">{S.rev.notAdmin} <a className="text-accent underline" href="/login?next=/review">{S.login.submit}</a></p></>);

  const waitingAnswer = new Set(queue.filter((o) => o.op === "answer").map((o) => o.item));
  const answered = (i: ReviewItem) => !!server[i.id]?.answer || waitingAnswer.has(i.id);
  const done = items.filter(answered).length;
  const inState = items.filter((i) => filter === "all" || (filter === "answered") === answered(i));
  const inFilter = inState.filter((i) => !how || (how === "words") === !!i.words);
  const shown = inFilter.filter((i) => area === "all" || i.area === area);
  const groups = AREAS.map((p) => ({ p, list: shown.filter((i) => i.area === p) })).filter((g) => g.list.length);
  const ids = new Set(items.map((i) => i.id));
  const closed = Object.entries(server).filter(([id, s]) => !ids.has(id) && s.answer);
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-[0.78rem] ${on ? "border-accent bg-accent/10 font-semibold text-accent" : "border-line/25 text-ink-dim"}`;

  return (
    <>
      <NidaanHeader session={session} />
      <main className="mx-auto max-w-3xl space-y-4 px-3 py-4 sm:px-4">
        <PageHead eyebrow={S.rev.nav} title={S.rev.title} lead={S.rev.intro} />
        <ul className="list-disc space-y-1 pl-5 text-[0.8rem] leading-snug text-ink-dim">{S.rev.tips.map((t) => <li key={t}>{t}</li>)}</ul>

        <div className="sticky top-[var(--nav-h)] z-20 -mx-3 flex flex-wrap items-center gap-2 border-b border-line/15 bg-bg-base/95 px-3 py-2 backdrop-blur sm:-mx-4 sm:px-4">
          <span className="hidden text-[0.8rem] font-semibold text-ink sm:inline" data-counts>{S.rev.counts(done, items.length)}</span>
          {queue.length > 0 && (
            <span className="flex items-center gap-1 text-[0.78rem] text-accent-amber" data-waiting={queue.length}>
              <CloudOff size={14} aria-hidden /> {S.rev.waiting(queue.length)}</span>
          )}
          {queue.length > 0 && (
            <button type="button" onClick={send} disabled={busy} className="flex items-center gap-1 rounded-lg border border-accent/40 px-2.5 py-1 text-[0.78rem] font-medium text-accent disabled:opacity-50">
              {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <UploadCloud size={14} aria-hidden />} {busy ? S.rev.uploading : S.rev.uploadNow}</button>
          )}
          <span className="flex-1" />
          {(["open", "answered", "all"] as Filter[]).map((f) => (
            <button key={f} type="button" onClick={() => setFilter(f)} className={chip(filter === f)} data-filter={f} aria-pressed={filter === f}>
              {S.rev[f]} {f === "open" ? items.length - done : f === "answered" ? done : items.length}</button>
          ))}
          <div className="flex w-full gap-1.5">
            {([["words", S.rev.byWords], ["photo", S.rev.byPhoto]] as const).map(([k, t]) => (   // pressed again: both
              <button key={k} type="button" onClick={() => setHow(how === k ? null : k)} className={chip(how === k)} data-how={k} aria-pressed={how === k}>
                {t} {inState.filter((i) => (k === "words") === !!i.words).length}</button>
            ))}
          </div>
          <div className="-mx-3 flex w-[calc(100%+1.5rem)] gap-1.5 overflow-x-auto px-3 pb-0.5 sm:flex-wrap sm:overflow-visible">
            {(["all", ...AREAS] as const).map((a) => (
              <button key={a} type="button" onClick={() => setArea(a)} className={`shrink-0 ${chip(area === a)}`} data-area={a} aria-pressed={area === a}>
                {S.rev.areas[a]} {a === "all" ? inFilter.length : inFilter.filter((i) => i.area === a).length}</button>
            ))}
          </div>
        </div>
        {msg && (
          <div role="status" className={`text-[0.8rem] ${msg.bad ? "text-accent-red" : "text-ink-dim"}`} data-msg>
            {msg.text}{msg.bad && <ul className="mt-1 list-disc pl-5">{msg.bad.map((b) => <li key={b}>{b}</li>)}</ul>}
          </div>
        )}

        {groups.map(({ p, list }) => (
          <section key={p} className="space-y-3 pt-2" data-group={p}>
            <h2 className="text-[1rem] font-semibold leading-snug text-ink">{S.rev.areas[p]} <span className="text-[0.78rem] font-normal text-ink-dim">{list.length}</span></h2>
            <ul className="space-y-3">
              {list.map((i) => <li key={i.id}><ItemCard item={i} saved={server[i.id]} queue={queue.filter((o) => o.item === i.id)} put={put} /></li>)}
            </ul>
          </section>
        ))}
        {!groups.length && <p className="text-[0.85rem] text-ink-dim">{S.rev.nothing}</p>}

        {closed.length > 0 && (
          <details className="space-y-1 pt-3" data-settled>
            <summary className="cursor-pointer text-[0.85rem] font-semibold text-ink">{S.rev.closedTitle} ({closed.length})</summary>
            <p className="text-[0.75rem] text-ink-faint">{S.rev.closedNote}</p>
            <ul className="text-[0.78rem] text-ink-dim">{closed.map(([id, s]) => <li key={id} data-closed={id}>{[id, s.answer!.place, s.answer!.note].filter(Boolean).join(" · ")}</li>)}</ul>
          </details>
        )}
      </main>
    </>
  );
}

function ItemCard({ item, saved, queue, put }: {
  item: ReviewItem; saved?: Saved; queue: Op[]; put: (o: Parameters<typeof enqueue>[0]) => Promise<void>;
}) {
  const queued = queue.find((o) => o.op === "answer") as Extract<Op, { op: "answer" }> | undefined;
  const base = queued?.answer ?? saved?.answer ?? EMPTY;
  const [a, setA] = useState<Answer>(base);
  const [dirty, setDirty] = useState(false);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);   // the card's inside, its photos included, is made when it is opened
  useEffect(() => { if (!dirty) setA(base); }, [base, dirty]);
  const set = (p: Partial<Answer>) => { setA((x) => ({ ...x, ...p })); setDirty(true); setNote(""); };
  const status = queued ? "pending" : saved?.answer ? "answered" : "open";

  async function save() {
    await put({ op: "answer", item: item.id, answer: a });
    setDirty(false);
    setNote(navigator.onLine ? S.rev.saved : S.rev.savedHere);
  }

  async function add(kind: MediaKind, files: FileList | null) {
    for (const f of Array.from(files || [])) {
      if (kind === "video") {
        if (f.size > MAX_VIDEO) { setNote(S.rev.tooLong); continue; }
        await put({ op: "media", item: item.id, kind, id: newId(), blob: f, type: f.type || "video/mp4" });
      } else {
        const b = await shrink(f);
        if (!b) { setNote(S.rev.unreadable); continue; }
        await put({ op: "media", item: item.id, kind, id: newId(), blob: b, type: "image/jpeg" });
      }
    }
  }

  const gone = new Set(queue.flatMap((o) => (o.op === "delete" ? [o.name] : [])));
  const media = (saved?.media || []).filter((m) => !gone.has(m.name));
  const waiting = queue.filter((o): o is Extract<Op, { op: "media" }> => o.op === "media");
  const tag = { open: "bg-line/10 text-ink-dim", answered: "bg-accent-green/15 text-accent-green", pending: "bg-accent-amber/15 text-accent-amber" }[status];
  const field = "w-full rounded-lg border border-line/25 bg-bg-card px-2.5 py-2 text-[0.85rem] text-ink focus:border-accent/60 focus:outline-none";
  const label = "block text-[0.72rem] font-semibold uppercase tracking-wide text-ink-faint";

  return (
    <details className="group rounded-xl border border-line/15 bg-bg-card" data-item={item.id} data-status={status}
      onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-start gap-2 px-3.5 py-3">
        <span className="min-w-0 flex-1">
          <span className="block text-[0.68rem] font-semibold uppercase tracking-wide text-accent">{item.words ? S.rev.byWords : S.rev.byPhoto} · {S.rev.kinds[item.kind]}</span>
          <span className="block text-[0.9rem] font-medium leading-snug text-ink">{item.title}</span>
        </span>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[0.68rem] font-semibold ${tag}`}>
          {status === "open" ? S.rev.open : status === "answered" ? S.rev.answered : S.rev.pendingTag}</span>
      </summary>

      {open && <div className="space-y-3 border-t border-line/10 px-3.5 pb-4 pt-3">
        <p className="text-[0.92rem] font-semibold leading-snug text-ink">{item.ask}</p>
        {(item.quote || item.src) && (
          <p className="text-[0.78rem] leading-snug text-ink-dim">
            {item.quote && <>“{item.quote}” </>}
            {item.src && <a href={pageUrl(item.src.doc, item.src.p)} target="_blank" rel="noopener" className="text-accent hover:underline">
              {item.src.doc?.t ? `${item.src.doc.t}, ` : ""}{S.rev.source(item.src.p)}</a>}
          </p>
        )}
        {item.known && <p className="text-[0.82rem] leading-snug text-ink" data-known><b>{S.rev.known}</b> {item.known}</p>}
        {item.shots && (
          <div data-shots>
            <span className={label}>{S.rev.shots}</span>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-[0.85rem] leading-snug text-ink">{item.shots.map((t) => <li key={t}>{t}</li>)}</ol>
          </div>
        )}
        {item.shownBy && <p className="text-[0.82rem] leading-snug text-ink">{S.rev.shownBy(item.shownBy)}</p>}
        {item.note && <p className="text-[0.78rem] text-accent-amber">{item.note}</p>}

        {(item.guess || !item.words) && <div className="rounded-lg bg-bg-sunken px-3 py-2 text-[0.8rem]">
          {item.guess ? (
            <>
              <p className="text-ink-dim">{S.rev.shows}: <b className="text-ink">{item.guess.pn}</b>{" "}
                <span className="font-mono text-[0.72rem] text-ink-faint">({item.guess.part} · {item.guess.coach})</span>
                {item.guess.near && <span className="ml-1.5 rounded bg-accent-amber/15 px-1 text-[0.72rem] text-accent-amber">{S.rev.nearest}</span>}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <a href={item.guess.href} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-accent hover:underline"><Box size={14} aria-hidden /> {S.rev.open3d}</a>
                <span className="flex-1" />
                <span className="text-ink-faint">{S.rev.right}</span>
                {([[true, S.rev.yes], [false, S.rev.no]] as const).map(([v, t]) => (   // pressed again: not said
                  <button key={String(v)} type="button" onClick={() => set({ correct: a.correct === v ? null : v })} aria-pressed={a.correct === v} data-correct={String(v)}
                    className={`rounded-md border px-2 py-0.5 text-[0.75rem] ${a.correct === v ? "border-accent bg-accent/10 text-accent" : "border-line/25 text-ink-dim"}`}>{t}</button>
                ))}
              </div>
            </>
          ) : <p className="text-ink-dim">{S.rev.notShown}</p>}
        </div>}

        {!item.words && <>
        <fieldset>
          <legend className={label}>{S.rev.coaches}</legend>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {COACHES.map((c) => {
              const on = a.coaches.includes(c);
              return (
                <button key={c} type="button" aria-pressed={on} data-coach-type={c}
                  onClick={() => set({ coaches: on ? a.coaches.filter((x) => x !== c) : [...a.coaches, c] })}
                  className={`min-w-[4rem] rounded-lg border px-3 py-1.5 text-[0.82rem] font-medium ${on ? "border-accent bg-accent text-white" : "border-line/25 text-ink-dim"}`}>{c}</button>
              );
            })}
          </div>
        </fieldset>
        <label className="block">
          <span className={label}>{S.rev.place}</span>
          <select value={a.place} onChange={(e) => set({ place: e.target.value })} className={`${field} mt-1`} data-place-select>
            <option value="">{S.rev.pick}</option>
            {PLACES.map((p) => <option key={p}>{p}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={label}>{S.rev.plate}</span>
          <input value={a.plate} maxLength={300} onChange={(e) => set({ plate: e.target.value })} className={`${field} mt-1`} data-plate />
        </label>
        </>}
        <label className="block">
          <span className={label}>{item.words ? S.rev.answer : S.rev.note}</span>
          <textarea value={a.note} maxLength={3000} rows={item.words ? 3 : 2} onChange={(e) => set({ note: e.target.value })} className={`${field} mt-1`} data-note />
        </label>

        <div>
          <span className={label}>{item.words ? S.rev.optional : S.rev.photos}</span>
          <div className="mt-1 grid grid-cols-3 gap-2">
            <Shoot kind="wide" icon={<Camera size={18} aria-hidden />} text={S.rev.wide} hint={S.rev.wideHint} accept="image/*" onFiles={add} />
            <Shoot kind="close" icon={<Camera size={18} aria-hidden />} text={S.rev.close} hint={S.rev.closeHint} accept="image/*" onFiles={add} />
            <Shoot kind="video" icon={<Film size={18} aria-hidden />} text={S.rev.video} accept="video/*" onFiles={add} />
          </div>
          {(media.length > 0 || waiting.length > 0) && (
            <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
              {media.map((m) => <Thumb key={m.name} m={m} onRemove={() => put({ op: "delete", item: item.id, name: m.name })} />)}
              {waiting.map((o) => <Thumb key={o.key} blob={o.blob} kind={o.kind} />)}
            </ul>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button type="button" onClick={save} disabled={!dirty} data-save
            className="rounded-lg bg-accent px-4 py-2 text-[0.85rem] font-semibold text-white disabled:opacity-40">{S.rev.save}</button>
          {note && <span className="text-[0.78rem] text-ink-dim" role="status" data-note-msg>{note}</span>}
        </div>
      </div>}
    </details>
  );
}

function Shoot({ kind, icon, text, hint, accept, onFiles }: {
  kind: MediaKind; icon: React.ReactNode; text: string; hint?: string; accept: string; onFiles: (k: MediaKind, f: FileList | null) => void;
}) {
  return (
    <label className="flex cursor-pointer flex-col items-center gap-0.5 rounded-lg border border-dashed border-accent/40 px-1 py-2.5 text-center text-accent active:bg-accent/10">
      {icon}
      <span className="text-[0.75rem] font-semibold leading-tight">{text}</span>
      {hint && <span className="text-[0.65rem] leading-tight text-ink-faint">{hint}</span>}
      <input type="file" accept={accept} multiple={kind !== "video"} className="sr-only" data-shoot={kind}
        onChange={(e) => { onFiles(kind, e.target.files); e.target.value = ""; }} />
    </label>
  );
}

function Thumb({ m, blob, kind, onRemove }: { m?: Media; blob?: Blob; kind?: MediaKind; onRemove?: () => void }) {
  const [local, setLocal] = useState<string>();
  const made = useRef<string>();
  useEffect(() => {
    if (!blob) return;
    made.current = URL.createObjectURL(blob);
    setLocal(made.current);
    return () => { if (made.current) URL.revokeObjectURL(made.current); };
  }, [blob]);
  const src = m?.url || local;
  const k = m?.kind || kind;
  return (
    <li className="relative aspect-square overflow-hidden rounded-lg border border-line/20 bg-bg-sunken" data-media={m ? m.name : "waiting"}>
      {src && (k === "video"
        ? <video src={src} className="h-full w-full object-cover" muted playsInline preload="metadata" controls={!!m} />
        // eslint-disable-next-line @next/next/no-img-element
        : <a href={src} target="_blank" rel="noopener"><img src={src} alt={k || ""} className="h-full w-full object-cover" /></a>)}
      <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[0.6rem] font-semibold text-white">{k && S.rev[k]}</span>
      {!m && <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-accent-amber/90 py-0.5 text-[0.6rem] font-semibold text-black">
        <CloudOff size={11} aria-hidden /> {S.rev.pendingTag}</span>}
      {m && onRemove && (
        <button type="button" onClick={onRemove} aria-label={S.rev.remove} data-remove={m.name}
          className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white"><X size={13} /></button>
      )}
    </li>
  );
}

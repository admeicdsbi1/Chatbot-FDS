import { NidaanError } from "./api";
import { deleteMedia, saveAnswer, uploadMedia, type Answer, type MediaKind } from "./review";

/**
 * The site review's outbox: answers and photos wait here, in IndexedDB on the phone, until they reach
 * the server. Pit lines often have no network, and a page reload must not lose a photo. An answer
 * replaces the item's earlier unsent one; a photo keeps its own id, so a retried upload after a dropped
 * connection is not stored twice (the server ignores an id it already has).
 */
export type Op =
  | { key: string; at: number; op: "answer"; item: string; answer: Answer }
  | { key: string; at: number; op: "media"; item: string; kind: MediaKind; id: string; blob: Blob; type: string }
  | { key: string; at: number; op: "delete"; item: string; name: string };

const DB = "nidaan-review", STORE = "outbox";

function open(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "key" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((ok, fail) => {
    const t = db.transaction(STORE, mode);
    const r = f(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); ok(r.result); };
    t.onerror = () => { db.close(); fail(t.error); };
  });
}

type New<T> = T extends Op ? Omit<T, "key" | "at"> : never;
export function enqueue(o: New<Op>) {
  const key = o.op === "answer" ? `answer:${o.item}` : o.op === "media" ? `media:${o.item}:${o.id}` : `delete:${o.item}:${o.name}`;
  return tx("readwrite", (s) => s.put({ ...o, key, at: Date.now() }));
}

export const pending = () => tx<Op[]>("readonly", (s) => s.getAll() as IDBRequest<Op[]>).then((a) => a.sort((x, y) => x.at - y.at));
const drop = (key: string) => tx("readwrite", (s) => s.delete(key));

function send(o: Op) {
  if (o.op === "answer") return saveAnswer(o.item, o.answer);
  if (o.op === "media") return uploadMedia(o.item, o.kind, o.id, new Blob([o.blob], { type: o.type }));
  return deleteMedia(o.item, o.name);
}

let running: Promise<{ sent: number; refused: string[] }> | null = null;
/** Sends what is waiting, oldest first. Stops at the first network failure (the rest wait for the next
 *  try); a request the server refuses is dropped and reported, since sending it again cannot help. */
export function flush(): Promise<{ sent: number; refused: string[] }> {
  if (running) return running;
  running = (async () => {
    let sent = 0;
    const refused: string[] = [];
    for (const o of await pending()) {
      try {
        await send(o);
        sent++;
      } catch (e) {
        if (!(e instanceof NidaanError) || e.status === 401 || e.status === 408 || e.status === 429 || e.status >= 500) break;
        refused.push(`${o.item}: ${e.message}`);
        if (o.op === "delete" && e.status === 404) refused.pop();   // already gone
      }
      await drop(o.key);
    }
    return { sent, refused };
  })().finally(() => { running = null; });
  return running;
}

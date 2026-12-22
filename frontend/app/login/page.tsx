"use client";
import { useState } from "react";
import NidaanHeader from "@/components/nidaan/NidaanHeader";
import { NidaanMark, TricolourRule } from "@/components/brand/Brand";
import { login, NidaanError } from "@/lib/nidaan/api";
import { S } from "@/lib/nidaan/strings";

export default function LoginPage() {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const s = await login(pw);
      const next = new URLSearchParams(location.search).get("next") || "";
      // only a path on this site, never another origin
      location.replace(/^\/(?!\/)/.test(next) ? next : s.role === "admin" ? "/admin/cases" : "/cases");
    } catch (e) {
      setErr(e instanceof NidaanError && e.status === 401 ? S.login.wrong : S.loadFailed);
      setBusy(false);
    }
  }

  return (
    <>
      <NidaanHeader session={null} />
      <main className="mx-auto mt-16 max-w-sm px-4">
        <form onSubmit={submit} className="space-y-3 rounded-2xl border border-glow/25 bg-bg-card/80 p-5 shadow-glow backdrop-blur">
          <div className="flex items-center gap-2.5">
            <NidaanMark size={34} />
            <h1 className="font-display text-[1.25rem] font-semibold text-ink">{S.login.title}</h1>
          </div>
          <TricolourRule className="!w-16" />
          <label className="block text-[0.82rem] text-ink-dim">
            {S.login.password}
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus required
              className="mt-1 w-full rounded-lg border border-line/20 bg-bg-sunken px-3 py-2.5 text-ink outline-none focus:border-glow/70" />
          </label>
          {err && <p role="alert" className="text-[0.82rem] text-accent-red">{err}</p>}
          <button type="submit" disabled={busy}
            className="h-11 w-full rounded-lg bg-saffron px-3 font-display text-[0.92rem] font-semibold text-[#0d1726] transition hover:brightness-110 disabled:opacity-60">
            {busy ? S.loading : S.login.submit}
          </button>
          <p className="text-[0.75rem] text-ink-faint">{S.login.hint}</p>
        </form>
      </main>
    </>
  );
}

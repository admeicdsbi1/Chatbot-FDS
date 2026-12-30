"use client";
import { useEffect, useState } from "react";
import { API_BASE } from "@/lib/api";
import type { CaseDetail, CaseSummary, Part, Problem, VersionRow } from "./types";

// The Nidaan login: a signed token from POST /api/auth/login, kept on this device.
export interface Session { token: string; role: "staff" | "admin"; expires: number }
const KEY = "cma.v1.nidaan.session";
const KEPT = "cma.v1.nidaan.kept.";   // answers kept on this device, see useKept

export function getSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null") as Session | null;
    return s && s.expires * 1000 > Date.now() ? s : null;
  } catch {
    return null;
  }
}

/** End the session on this device, with the cases kept on it. */
function forget() {
  try {
    localStorage.removeItem(KEY);
    Object.keys(localStorage).filter((k) => k.startsWith(KEPT)).forEach((k) => localStorage.removeItem(k));
  } catch { /* storage blocked */ }
}

export function logout() {
  forget();
  location.href = "/login";
}

/** The session, or a redirect to /login that returns here. Null until known. */
export function useSession(): Session | null {
  const [s, setS] = useState<Session | null>(null);
  useEffect(() => {
    const cur = getSession();
    if (!cur) location.replace("/login?next=" + encodeURIComponent(location.pathname + location.search));
    else setS(cur);
  }, []);
  return s;
}

export class NidaanError extends Error {
  constructor(public status: number, public problems: Problem[], message: string) { super(message); }
}

export async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const s = getSession();
  const r = await fetch(API_BASE + path, {
    ...init,
    headers: { ...(init.headers || {}), ...(s ? { Authorization: `Bearer ${s.token}` } : {}) },
  });
  const body = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== "/api/auth/login") {
    forget();
    location.replace("/login?next=" + encodeURIComponent(location.pathname + location.search));
  }
  if (!r.ok) throw new NidaanError(r.status, body.errors || [], body.detail || `HTTP ${r.status}`);
  return body as T;
}

export async function login(password: string): Promise<Session> {
  const s = await call<Session>("/api/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }),
  });
  localStorage.setItem(KEY, JSON.stringify(s));
  return s;
}

export const listCases = () => call<{ cases: CaseSummary[] }>("/api/cases").then((r) => r.cases);
export const getCase = (id: string, version?: number) =>
  call<CaseDetail>(`/api/cases/${encodeURIComponent(id)}` + (version ? `?version=${version}` : ""));
export const listParts = () => call<{ parts: Part[] }>("/api/parts").then((r) => r.parts);
export const listVersions = () => call<{ versions: VersionRow[] }>("/api/admin/cases").then((r) => r.versions);
export const publishCase = (id: string, version: number) =>
  call<{ status: string }>(`/api/admin/cases/${encodeURIComponent(id)}/${version}/publish`, { method: "POST" });
export const unpublishCase = (id: string, version: number) =>
  call<{ status: string }>(`/api/admin/cases/${encodeURIComponent(id)}/${version}/unpublish`, { method: "POST" });
export const deleteDraft = (id: string, version: number) =>
  call<{ status: string }>(`/api/admin/cases/${encodeURIComponent(id)}/${version}`, { method: "DELETE" });
export function uploadCase(file: File) {
  const fd = new FormData();
  fd.append("file", file);
  return call<{ case_id: string; version: number }>("/api/admin/cases", { method: "POST", body: fd });
}

/**
 * A slow read, shown at once from this device's copy of the last answer and brought up to date when the new
 * one comes (the API is on a small server: seconds, more when it has slept). An unchanged answer keeps the
 * same object, so nothing on the page starts again. `load` runs when `on` is true; `failed` only without a copy.
 */
export function useKept<T>(key: string, load: () => Promise<T>, on: boolean): { v: T | null; failed: boolean } {
  const [r, setR] = useState<{ v: T | null; failed: boolean }>({ v: null, failed: false });
  useEffect(() => {
    if (!on) return;
    let raw: string | null = null, gone = false;
    try {
      raw = localStorage.getItem(KEPT + key);
      if (raw) setR({ v: JSON.parse(raw), failed: false });
    } catch { raw = null; }
    load().then((v) => {
      const now = JSON.stringify(v);
      if (now !== raw) { try { localStorage.setItem(KEPT + key, now); } catch { /* storage full or blocked */ } }
      if (!gone && now !== raw) setR({ v, failed: false });
    }).catch(() => { if (!gone) setR((x) => ({ v: x.v, failed: !x.v })); });
    return () => { gone = true; };
  }, [key, on]);   // eslint-disable-line react-hooks/exhaustive-deps
  return r;
}

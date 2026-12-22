"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import AppShell from "@/components/AppShell";
import Header from "@/components/Header";
import Rail from "@/components/Rail";
import Chat from "@/components/Chat";
import Composer from "@/components/Composer";
import ThinkingPipeline from "@/components/ThinkingPipeline";
import Disambiguation from "@/components/Disambiguation";
import ReferenceLibrary from "@/components/ReferenceLibrary";
import SavedPanel from "@/components/SavedPanel";
import { ApiError, sendChat, transcribe } from "@/lib/api";
import { speak, stopSpeaking, isTTSSupported } from "@/lib/tts";
import { S } from "@/lib/nidaan/strings";
import {
  loadActiveThreadId,
  loadSaved,
  loadScope,
  loadThreads,
  persistSaved,
  saveActiveThreadId,
  saveScope,
  saveThreads,
  threadTitle,
  upsertThread,
} from "@/lib/storage";
import type {
  CaseContext,
  CoachScope,
  Message,
  SavedAnswer,
  Stage,
  Thread,
} from "@/lib/types";

function uid() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function chatErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.kind) {
      case "timeout":
        return "⚠️ Server took too long to respond — it may be waking up from sleep. Please try again in a minute.";
      case "network":
        return "⚠️ No connection to the server. Check your internet and try again.";
      case "server":
        return "⚠️ Server error while answering. Please try again.";
      case "http":
        return `⚠️ Request failed (${e.status ?? "error"}). Please try again.`;
      case "cancelled":
        return "Request stopped.";
    }
  }
  return "⚠️ Could not reach the server. Check your connection and try again.";
}

interface Disamb {
  heard: string;
  alternatives: string[];
}

export default function Page() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [stage, setStage] = useState<Stage>("idle");
  // Set when an answer is taking far longer than usual, so a slow request
  // reads as "still working" rather than as a frozen app.
  const [slow, setSlow] = useState(false);
  // Off until mounted: the server has no speech synthesis, so starting from
  // isTTSSupported() rendered a different button there (a hydration error on Next 15).
  const [voiceOn, setVoiceOn] = useState(false);
  const [disamb, setDisamb] = useState<Disamb | null>(null);

  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedAnswer[]>([]);
  const [scope, setScope] = useState<CoachScope>("");
  const [railOpen, setRailOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  // Set when the chat is opened from a Nidaan case ("Ask about this").
  const [caseCtx, setCaseCtx] = useState<CaseContext | null>(null);
  // A question from the landing page, sent once the saved scope is restored.
  const [sendNow, setSendNow] = useState("");

  const busy = stage !== "idle";
  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;
  const abortRef = useRef<AbortController | null>(null);
  const hydrated = useRef(false);

  // ---- restore from the device ----
  useEffect(() => {
    setVoiceOn(isTTSSupported());
    const t = loadThreads();
    setThreads(t);
    setSaved(loadSaved());
    setScope(loadScope());
    const q = new URLSearchParams(location.search);
    const ctx = q.get("case")
      ? { case_id: q.get("case")!, step_id: q.get("step") || undefined,
          part_ids: (q.get("parts") || "").split(",").filter(Boolean), coach_type: q.get("coach") || undefined }
      : null;
    setCaseCtx(ctx);
    // the 3D viewer's "Ask about this part": the question is put in the box, not sent;
    // the landing's Ask box adds send=1, and the question goes at once (see the effect below)
    const ask = (q.get("ask") || "").trim().slice(0, 500);
    if (ask && q.get("send") === "1") setSendNow(ask);
    else if (ask) setInput(ask);
    if (q.get("library") === "1") setLibraryOpen(true);
    const activeId = loadActiveThreadId();
    const active = activeId ? t.find((x) => x.id === activeId) : undefined;
    if (active && !ctx && !ask) {   // a case or part question starts a fresh thread
      setMessages(active.messages);
      setActiveThreadId(active.id);
    }
    hydrated.current = true;
  }, []);


  // ---- persist the conversation as it grows ----
  useEffect(() => {
    if (!hydrated.current || messages.length === 0) return;
    const id = activeThreadId || uid();
    if (!activeThreadId) {
      setActiveThreadId(id);
      saveActiveThreadId(id);
    }
    setThreads((prev) => {
      const existing = prev.find((t) => t.id === id);
      const next = upsertThread(prev, {
        id,
        title: threadTitle(messages),
        createdAt: existing?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
        messages,
      });
      saveThreads(next);
      return next;
    });
  }, [messages, activeThreadId]);

  // The case player moves the context along as the user changes step.
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin === location.origin && e.source === window.parent && e.data?.type === "nidaan:context")
        setCaseCtx(e.data.context);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, []);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const ask = useCallback(
    async (questionRaw: string) => {
      const question = questionRaw.trim();
      if (!question || busy) return;
      setDisamb(null);
      setInput("");
      setRailOpen(false);
      stopSpeaking();

      const userMsg: Message = {
        id: uid(),
        role: "user",
        content: question,
        ts: Date.now(),
      };
      setMessages((m) => [...m, userMsg]);

      const ctrl = new AbortController();
      abortRef.current = ctrl;
      // The request is one round trip, so the server cannot report its stage.
      // Advance the strip on the typical timings (retrieval is a few seconds,
      // then the model writes) so the wait shows progress.
      const timers = [
        setTimeout(() => setStage((s) => (s === "searching" ? "reading" : s)), 3000),
        setTimeout(() => setStage((s) => (s === "reading" ? "generating" : s)), 6000),
        setTimeout(() => setSlow(true), 20000),
      ];
      try {
        const history = messagesRef.current; // prior turns for context
        setStage("searching");
        const res = await sendChat(question, history, scope, ctrl.signal, caseCtx ?? undefined);
        timers.forEach(clearTimeout);
        setSlow(false);
        setStage("generating");

        const botMsg: Message = {
          id: uid(),
          role: "assistant",
          content: res.answer,
          sources: res.sources || undefined,
          sourcesList: res.sources_list?.length ? res.sources_list : undefined,
          lang: res.lang,
          retrievalCount: res.retrieval_count,
          retrievalMode: res.retrieval_mode,
          valuesSuppressed: res.values_suppressed,
          clarify: res.clarify,
          requestId: res.request_id,
          provider: res.provider,
          parts: res.parts?.length ? res.parts : undefined,
          relatedCases: res.related_cases?.length ? res.related_cases : undefined,
          ts: Date.now(),
        };
        setMessages((m) => [...m, botMsg]);

        if (voiceOn && res.answer && !res.answer.startsWith("⚠️")) {
          setStage("speaking");
          speak(res.answer, res.lang);
        }
      } catch (e) {
        console.error("chat failed:", e);
        setMessages((m) => [
          ...m,
          {
            id: uid(),
            role: "assistant",
            content: chatErrorMessage(e),
            ts: Date.now(),
          },
        ]);
      } finally {
        timers.forEach(clearTimeout);
        setSlow(false);
        abortRef.current = null;
        setStage("idle");
      }
    },
    [busy, voiceOn, scope, caseCtx]
  );

  useEffect(() => {
    if (!sendNow) return;
    setSendNow("");
    ask(sendNow);
  }, [sendNow, ask]);

  // Drop the failed answer and the question it answered, then ask again —
  // otherwise the ⚠️ text would go back to the model as conversation history.
  const retry = useCallback(
    (failed: Message, question: string) => {
      if (busy) return;
      const cur = messagesRef.current;
      const i = cur.findIndex((m) => m.id === failed.id);
      const next =
        i > 0 && cur[i - 1].role === "user"
          ? [...cur.slice(0, i - 1), ...cur.slice(i + 1)]
          : cur.filter((m) => m.id !== failed.id);
      messagesRef.current = next;
      setMessages(next);
      ask(question);
    },
    [busy, ask]
  );

  // Keep the rating on the message so it is saved with the thread.
  const rate = useCallback((m: Message, rating: "up" | "down") => {
    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, rating } : x)));
  }, []);

  const handleAudio = useCallback(async (blob: Blob) => {
    setDisamb(null);
    setStage("transcribing");
    try {
      const res = await transcribe(blob);
      if (!res.text) {
        setMessages((m) => [
          ...m,
          {
            id: uid(),
            role: "assistant",
            content:
              "⚠️ Could not understand the audio. Speak clearly close to the mic, or type your question.",
            ts: Date.now(),
          },
        ]);
        return;
      }
      if (res.confidence >= 0.55) {
        // Confident → drop into the box for one-tap confirm/edit.
        setInput(res.text);
      } else {
        setDisamb({ heard: res.text, alternatives: res.alternatives || [] });
        setInput(res.text);
      }
    } catch {
      setMessages((m) => [
        ...m,
        {
          id: uid(),
          role: "assistant",
          content: "⚠️ Voice service unavailable. Please type your question.",
          ts: Date.now(),
        },
      ]);
    } finally {
      setStage("idle");
    }
  }, []);

  const replay = useCallback(
    (m: Message) => {
      if (!voiceOn) setVoiceOn(true);
      speak(m.content, m.lang || "en");
    },
    [voiceOn]
  );

  const toggleVoice = useCallback(() => {
    setVoiceOn((v) => {
      if (v) stopSpeaking();
      return !v;
    });
  }, []);

  // ---- threads ----
  const newThread = useCallback(() => {
    stopSpeaking();
    setMessages([]);
    setActiveThreadId(null);
    saveActiveThreadId(null);
    setDisamb(null);
    setInput("");
    setRailOpen(false);
  }, []);

  const openThread = useCallback(
    (id: string) => {
      const t = threads.find((x) => x.id === id);
      if (!t) return;
      stopSpeaking();
      setMessages(t.messages);
      setActiveThreadId(id);
      saveActiveThreadId(id);
      setRailOpen(false);
    },
    [threads]
  );

  const deleteThread = useCallback(
    (id: string) => {
      setThreads((prev) => {
        const next = prev.filter((t) => t.id !== id);
        saveThreads(next);
        return next;
      });
      if (id === activeThreadId) {
        setMessages([]);
        setActiveThreadId(null);
        saveActiveThreadId(null);
      }
    },
    [activeThreadId]
  );

  // ---- saved answers ----
  const toggleSave = useCallback((m: Message, question: string) => {
    setSaved((prev) => {
      const exists = prev.some((s) => s.id === m.id);
      const next = exists
        ? prev.filter((s) => s.id !== m.id)
        : [
            {
              id: m.id,
              question: question || threadTitle([m]),
              answer: m.content,
              sourcesList: m.sourcesList,
              savedAt: Date.now(),
            },
            ...prev,
          ];
      persistSaved(next);
      return next;
    });
  }, []);

  const removeSaved = useCallback((id: string) => {
    setSaved((prev) => {
      const next = prev.filter((s) => s.id !== id);
      persistSaved(next);
      return next;
    });
  }, []);

  const isSaved = useCallback(
    (id: string) => saved.some((s) => s.id === id),
    [saved]
  );

  const changeScope = useCallback((s: CoachScope) => {
    setScope(s);
    saveScope(s);
  }, []);

  // ---- keyboard shortcuts ----
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setLibraryOpen(true);
        return;
      }
      if (e.key === "Escape" && busy) stop();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, stop]);

  const rail = (
    <Rail
      threads={threads}
      activeThreadId={activeThreadId}
      saved={saved}
      scope={scope}
      onScope={changeScope}
      onNewThread={newThread}
      onOpenThread={openThread}
      onDeleteThread={deleteThread}
      onOpenLibrary={() => {
        setLibraryOpen(true);
        setRailOpen(false);
      }}
      onOpenSaved={() => {
        setSavedOpen(true);
        setRailOpen(false);
      }}
    />
  );

  return (
    <AppShell rail={rail} railOpen={railOpen} onCloseRail={() => setRailOpen(false)}>
      <Header
        voiceOn={voiceOn}
        onToggleVoice={toggleVoice}
        onOpenRail={() => setRailOpen(true)}
        scope={scope}
        onScope={changeScope}
      />

      <Chat
        messages={messages}
        onReplay={replay}
        onPickQuestion={(q) => ask(q)}
        onToggleSave={toggleSave}
        onRate={rate}
        onRetry={retry}
        isSaved={isSaved}
      />

      <div className="flex flex-col gap-2">
        {caseCtx && (
          <p className="rounded-lg bg-accent/10 px-3 py-1.5 text-[0.78rem] text-accent">
            {S.chat.asking(caseCtx.case_id, caseCtx.step_id)}
          </p>
        )}
        <ThinkingPipeline stage={stage} slow={slow} />

        {disamb && (
          <Disambiguation
            heard={disamb.heard}
            alternatives={disamb.alternatives}
            onPick={(t) => {
              setInput(t);
              setDisamb(null);
            }}
          />
        )}

        <Composer
          value={input}
          onChange={setInput}
          onSubmit={() => ask(input)}
          onAudio={handleAudio}
          busy={busy}
          onStop={stop}
        />
      </div>

      {libraryOpen && <ReferenceLibrary onClose={() => setLibraryOpen(false)} />}
      {savedOpen && (
        <SavedPanel
          items={saved}
          onRemove={removeSaved}
          onClose={() => setSavedOpen(false)}
        />
      )}
    </AppShell>
  );
}

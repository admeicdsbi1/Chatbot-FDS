"use client";
import { ChevronDown, Volume2, VolumeX } from "lucide-react";
import NidaanNav from "@/components/nidaan/NidaanNav";
import { COACH_SCOPES } from "@/lib/types";
import type { CoachScope } from "@/lib/types";

/** The chat's header: Nidaan's navigation with the chat's own tools (coach scope, spoken replies).
 *  No bottom tab bar here: the question box keeps the bottom of the screen. */
export default function Header({
  voiceOn,
  onToggleVoice,
  onOpenRail,
  scope,
  onScope,
}: {
  voiceOn: boolean;
  onToggleVoice: () => void;
  onOpenRail: () => void;
  scope: CoachScope;
  onScope: (s: CoachScope) => void;
}) {
  const tools = (
    <>
      {/* Native select: one tap, one-handed, and accessible for free. */}
      <div className="relative shrink-0">
        <select
          value={scope}
          onChange={(e) => onScope(e.target.value as CoachScope)}
          aria-label="Coach scope"
          className="h-10 appearance-none rounded-lg border border-line/15 bg-bg-card pl-2.5 pr-7 text-[0.8rem] font-medium text-ink transition hover:border-glow/40 focus:outline-none"
        >
          {COACH_SCOPES.map((c) => (
            <option key={c.value || "all"} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <ChevronDown
          size={14}
          aria-hidden
          className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-ink-faint"
        />
      </div>
      <button
        type="button"
        onClick={onToggleVoice}
        aria-label={voiceOn ? "Mute spoken replies" : "Enable spoken replies"}
        title={voiceOn ? "Mute spoken replies" : "Enable spoken replies"}
        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line/15 text-ink-dim transition hover:border-glow/40 hover:text-glow active:scale-95"
      >
        {voiceOn ? <Volume2 size={18} aria-hidden /> : <VolumeX size={18} aria-hidden />}
      </button>
    </>
  );
  return <NidaanNav tools={tools} onMenu={onOpenRail} tabs={false} />;
}

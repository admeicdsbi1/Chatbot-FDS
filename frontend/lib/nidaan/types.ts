// The case file (backend/data/case.schema.json) and the API around it.
export type Tone = "fault" | "suspect" | "ok" | "info";

export interface Location { coach_position?: string; bogie?: 1 | 2; axle?: 1 | 2 | 3 | 4; side?: "L" | "R" | "centre" }
export interface CasePart { part_id: string; role: string; location?: Location; note?: string }
export interface View {
  coach_type?: string; coach_position?: string; camera?: string; isolate_layers?: number[];
  focus_part?: string; highlight?: { part_id: string; tone: Tone }[]; explode?: number; appearance?: string;
}
export interface Step { id: string; phase: string; title: string; narrative_md: string; view: View; evidence?: string[] }
export interface Reference {
  ref_id: string; doc_id?: string | null; title: string; issuer?: string; letter_no?: string | null;
  date?: string | null; pages?: number[]; clause?: string | null; relevance: string;
}
export interface Media { id: string; type: string; file: string; caption: string }
export interface Action { action: string; owner_role?: string; status?: string; ref_ids?: string[] }

export interface Case {
  case_id: string; title: string; summary: string; tags?: string[];
  classification: { system: string; severity: string; failure_mode: string };
  incident: {
    date: string; depot: string; zone?: string; formation?: "VB-8" | "VB-16" | "VB-20" | "NBRR";
    coach_position: string; coach_type: string; detection_method: string;
    section?: string | null; speed_kmph?: number | null; km_since_last_schedule?: number | null;
    last_schedule?: { type?: string; date?: string } | null; punctuality_loss_min?: number | null;
  };
  parts: CasePart[];
  steps: Step[];
  analysis: {
    why_chain: string[]; root_cause: string; confidence: string;
    fishbone?: Record<string, string[]>; contributing_factors?: string[]; open_questions?: string[];
  };
  actions: { immediate: Action[]; corrective: Action[]; preventive: Action[] };
  references: Reference[];
  media?: Media[];
  lessons?: string[];
  check_questions?: { q: string; options: string[]; answer_index: number; why: string }[];
}

export interface CaseDetail {
  version: number; status: string; published_at: string | null; case: Case;
  media: Record<string, string>; docs: Record<string, string>;
}
export interface CaseSummary { version: number; published_at: string; case: Case }
export interface Part { part_id: string; name: string; layer: number; coach_types: string[] }
export interface Problem { path: string; message: string }
export interface VersionRow { id: string; version: number; status: string; created_by: string; published_at: string | null }

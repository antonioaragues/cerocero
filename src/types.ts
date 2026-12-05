export type EvidenceLevel = "A" | "B" | "C" | "D";

export type ClaimKind = "hecho" | "declaracion";

export type ClaimState =
  | "confirmada"
  | "atribuida"
  | "en_disputa"
  | "abierta"
  | "desmentida"
  | "corregida";

export type EvidenceStance = "apoya" | "contradice";

/** Sections (§4.1). Deportes stays out of scope. */
export const SECTION_SLUGS = ["nacional", "internacional", "economia", "tecnologia", "ciencia", "cultura"] as const;

export type SectionSlug = (typeof SECTION_SLUGS)[number];

export type SourceKind = "oficial" | "agencia" | "medio" | "social_oficial";

export type SourceTier = "radar" | "standard";

export interface SourceConfig {
  id: string;
  name: string;
  kind: SourceKind;
  defaultLevel: EvidenceLevel;
  sectionHint: SectionSlug;
  /**
   * Outlet identity for independence checks (§3.1). Several feeds of the same outlet (e.g. El País
   * portada and El País Economía) share it, so an outlet never corroborates itself. Defaults to id.
   */
  outlet?: string;
  language: "es" | "en" | "fr" | "de";
  feedUrl: string;
  siteUrl: string;
  tier: SourceTier;
  isPaywalled?: boolean;
}

export interface ParsedFeedItem {
  url: string;
  title: string;
  summary: string;
  content: string;
  publishedAt: string;
  imageUrl?: string;
  imageCaption?: string;
  detectedOrigin: string | null;
}

export interface EvidenceInput {
  id?: string;
  sourceId: string;
  documentId: string;
  literalQuote: string;
  level: EvidenceLevel;
  stance: EvidenceStance;
  /** True only when an official/primary source has direct authority over the specific fact (§3.1) */
  isCompetent: boolean;
  /** Canonical origin identifier for independence checks (e.g. 'wire:efe' or 'source:el-pais') */
  originKey: string;
  verifiedLiteral: boolean;
}

export interface ClaimEvaluationInput {
  id?: string;
  text: string;
  kind: ClaimKind;
  speaker?: string | null;
  manualCorrection?: {
    note: string;
    time: string;
  } | null;
  evidence: EvidenceInput[];
}

export interface ClaimEvaluationResult {
  state: ClaimState;
  supportingIndependentCount: number;
  contradictingIndependentCount: number;
  hasCompetentASupport: boolean;
  hasCompetentAContradiction: boolean;
  reason: string;
}

export type SignalLevel = "alto" | "medio" | "bajo" | "ninguno";

export interface ImportanceSignals {
  impacto: SignalLevel;
  consecuencia: SignalLevel;
  utilidadInmediata: SignalLevel;
  /** Kind of immediate-utility notice; only some categories may appear in «Avisos» (§4.1) */
  alertCategory?: string | null;
  /** Count of independent origins (NOT total article count) */
  independentOrigins: number;
  /** Hours elapsed since the last substantial update */
  hoursSinceLastUpdate: number;
  /** True if the event has at least one confirmed claim */
  hasConfirmedClaim: boolean;
  /** True if the event consists only of statements with no real-world consequences */
  isStatementOnlyControversy: boolean;
}

/** LLM-assigned signals stored per event (merged across documents) — §3.5 */
export interface EventSignals {
  impacto: SignalLevel;
  consecuencia: SignalLevel;
  utilidadInmediata: SignalLevel;
  alertCategory?: string | null;
  isStatementOnlyControversy: boolean;
}

export interface ImportanceBreakdown {
  score: number;
  qualifiesForFrontPage: boolean;
  qualifiesForAlert: boolean;
  components: {
    impacto: number;
    consecuencia: number;
    cobertura: number;
    utilidadInmediata: number;
    actividad: number;
    penalizacion: number;
  };
}

export interface EditionWorkflowParams {
  trigger: "cron" | "manual";
  startedAt: string;
}

export interface LiveEventWorkflowParams {
  /** Events currently in «En vivo / Crítico» mode (may be empty for a scheduled mid-edition refresh) */
  eventIds: string[];
  reason: "live_mode" | "mid_edition_refresh" | "manual";
  startedAt: string;
}

export interface EditionAlertView {
  storyId: string;
  title: string;
  shortTitle: string;
  shortSource: string;
  meta: string;
}

export interface EditionClaimView {
  text: string;
  proofLabel: string;
  proofUrl: string;
  quote?: string;
}

export type SectionLabel = "Nacional" | "Internacional" | "Economía" | "Tecnología" | "Ciencia" | "Cultura";

export interface EditionStoryView {
  id: string;
  section: string;
  isLead?: boolean;
  /** True while the event is in «En vivo / Crítico» mode (§7) */
  isLive?: boolean;
  /**
   * Light version shipped inside the edition JSON (lists only need headline, summary, photo and
   * counts); the full story is fetched from /api/stories/:id when opened.
   */
  isPartial?: boolean;
  claimCounts?: { confirmado: number; segun: number; enDisputa: number; abierto: number };
  /** Light version only: disputed and open claims (text only), for «Cuestiones abiertas» in sections */
  openQuestions?: Array<{ state: "en-disputa" | "abierto"; text: string }>;
  timelineCount?: number;
  headline: string;
  summary: string;
  meta: string;
  whyHere?: string;
  image: string | null;
  imageAlt?: string;
  caption?: string;
  credit?: string;
  creditUrl?: string;
  publishedAt: string;
  updatedAt: string;
  updatedAtIso?: string;
  sourcesCount: number;
  independentOrigins: number;
  storyUpdateSinceVisit?: string;
  body: string[];
  correction?: {
    time: string;
    text: string;
  };
  claims: {
    confirmado: EditionClaimView[];
    segun: EditionClaimView[];
    enDisputa: EditionClaimView[];
    abierto: EditionClaimView[];
  };
  timeline: Array<{
    time: string;
    text: string;
    proof: string;
    proofUrl?: string;
    isCorrection?: boolean;
  }>;
  sources: {
    oficiales: Array<{ name: string; detail: string; url: string }>;
    propia: Array<{ name: string; detail: string; url: string }>;
    teletipo: Array<{ name: string; detail: string; url: string }>;
  };
  related: Array<{ id: string; headline: string }>;
}

export interface EditionCompactView {
  id: string;
  section: string;
  headline: string;
  meta: string;
  isLive?: boolean;
}

/** Entry of «El resto del día»: enough to list it; the full story loads on demand. */
export interface EditionDayItem {
  id: string;
  section: string;
  headline: string;
  summary: string;
  meta: string;
  updatedAt: string;
  updatedAtIso: string;
  isLive?: boolean;
}

export interface EditionSnapshot {
  editionId: string;
  publishedAtIso: string;
  editionTime: string;
  editionDate: string;
  totalSources: number;
  isDemoData?: boolean;
  sinceLastVisit: {
    recentLabel: string;
    recentChanges: Array<{ storyId: string; headline?: string; text: string; occurredAtIso?: string }>;
    longGapLabel: string;
    longGapSummary: string;
  };
  alerts: EditionAlertView[];
  featured: EditionStoryView[];
  compact: EditionCompactView[];
  /** Per-section story IDs ordered by importance (§4.1 «Secciones»), resolved via storiesById */
  sections?: Partial<Record<SectionLabel, string[]>>;
  /** «El resto del día»: other stories with news in the last 24 h, newest first (§4.1) */
  day?: EditionDayItem[];
  storiesById?: Record<string, EditionStoryView>;
}

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  /** Optional: without R2 the original texts are kept in D1 (documents.raw_text) for a week */
  RAW_DOCS?: R2Bucket;
  EDITION_KV: KVNamespace;
  VECTOR_INDEX?: VectorizeIndex;
  AI?: Ai;
  EDITION_WORKFLOW: Workflow<EditionWorkflowParams>;
  LIVE_EVENT_WORKFLOW: Workflow<LiveEventWorkflowParams>;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_EXTRACTION_MODEL?: string;
  OPENROUTER_EXTRACTION_FALLBACK?: string;
  OPENROUTER_DRAFTING_MODEL?: string;
  OPENROUTER_DRAFTING_FALLBACK?: string;
  AI_GATEWAY_OPENROUTER_URL?: string;
  ADMIN_TOKEN?: string;
  ENVIRONMENT?: string;
}

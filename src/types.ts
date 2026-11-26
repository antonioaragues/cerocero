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

export type SectionSlug = "nacional" | "internacional" | "economia";

export type SourceKind = "oficial" | "agencia" | "medio" | "social_oficial";

export type SourceTier = "radar" | "standard";

export interface SourceConfig {
  id: string;
  name: string;
  kind: SourceKind;
  defaultLevel: EvidenceLevel;
  sectionHint: SectionSlug;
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
  /** Count of independent origins (NOT total article count) */
  independentOrigins: number;
  /** Hours elapsed since the last substantial update */
  hoursSinceLastUpdate: number;
  /** True if the event has at least one confirmed claim */
  hasConfirmedClaim: boolean;
  /** True if the event consists only of statements with no real-world consequences */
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
  eventId: string;
  reason: string;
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

export interface EditionStoryView {
  id: string;
  section: string;
  isLead?: boolean;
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
    isCorrection?: boolean;
  }>;
  sources: {
    oficiales: Array<{ name: string; detail: string; url: string }>;
    propia: Array<{ name: string; detail: string; url: string }>;
    teletipo: Array<{ name: string; detail: string; url: string }>;
  };
  related: string[];
}

export interface EditionCompactView {
  id: string;
  section: string;
  headline: string;
  meta: string;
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
    recentChanges: Array<{ storyId: string; text: string; occurredAtIso?: string }>;
    longGapLabel: string;
    longGapSummary: string;
  };
  alerts: EditionAlertView[];
  featured: EditionStoryView[];
  compact: EditionCompactView[];
  storiesById?: Record<string, EditionStoryView>;
}

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  RAW_DOCS: R2Bucket;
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

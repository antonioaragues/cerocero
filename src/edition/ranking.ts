import type { EventSignals, SectionSlug } from "../types.ts";
import { computeImportanceScore, IMPORTANCE_WEIGHTS } from "../verification/scoring.ts";
import { tokenizeSignificant } from "../verification/clustering.ts";

/**
 * Deterministic front-page selection (§3.5 & §4.1), recomputed on every publication so the
 * activity decay is always current: an event that stops producing substantial updates sinks
 * on its own, and a fresh one rises, without any LLM call.
 */

export interface RankableEvent {
  id: string;
  section: SectionSlug;
  signals: EventSignals | null;
  independentOrigins: number;
  confirmedCount: number;
  lastSubstantialUpdateAt: string;
  liveMode: boolean;
  /** Used only to hide near-identical duplicates of the same story */
  headline?: string;
}

export interface RankedEvent extends RankableEvent {
  score: number;
  hoursSinceUpdate: number;
  qualifiesForAlert: boolean;
}

export interface RankedEdition {
  alerts: RankedEvent[];
  featured: RankedEvent[];
  compact: RankedEvent[];
  sections: Record<SectionSlug, RankedEvent[]>;
  /** «El resto del día»: everything else with news in the last 24 h, newest first */
  day: RankedEvent[];
}

export const RANKING_LIMITS = {
  maxAlerts: 3,
  minFeatured: 3,
  maxFeatured: 7,
  maxFront: 20,
  maxPerSection: 12,
  /** The front page is «today»: events without substantial updates for longer leave it (sections keep them) */
  frontMaxAgeHours: 24,
  /** «El resto del día» window and size */
  dayWindowHours: 24,
  maxDay: 60,
  /** «Avisos» must be current: an alert not updated for this long is dropped from the ribbon */
  alertMaxAgeHours: 24,
} as const;

const DEFAULT_SIGNALS: EventSignals = {
  impacto: "bajo",
  consecuencia: "bajo",
  utilidadInmediata: "ninguno",
  alertCategory: "ninguno",
  isStatementOnlyControversy: false,
};

export function scoreEvent(event: RankableEvent, nowMs: number): RankedEvent {
  const signals = event.signals ?? DEFAULT_SIGNALS;
  const updatedMs = Date.parse(event.lastSubstantialUpdateAt);
  const hoursSinceUpdate = Number.isNaN(updatedMs)
    ? 999
    : Math.max(0, (nowMs - updatedMs) / (60 * 60 * 1000));

  const breakdown = computeImportanceScore({
    impacto: signals.impacto,
    consecuencia: signals.consecuencia,
    utilidadInmediata: signals.utilidadInmediata,
    alertCategory: signals.alertCategory ?? null,
    independentOrigins: Math.max(1, event.independentOrigins),
    hoursSinceLastUpdate: hoursSinceUpdate,
    hasConfirmedClaim: event.confirmedCount > 0,
    isStatementOnlyControversy: signals.isStatementOnlyControversy && event.confirmedCount === 0,
  });

  return {
    ...event,
    score: breakdown.score,
    hoursSinceUpdate,
    qualifiesForAlert:
      breakdown.qualifiesForAlert && hoursSinceUpdate <= RANKING_LIMITS.alertMaxAgeHours,
  };
}

/**
 * The front page is a short list (§4.1): a story told by one outlet with nothing confirmed only
 * gets there when it is hard news (Nacional, Internacional) with both impact and consequence high.
 * Otherwise it stays in its section until another origin or an official source backs it.
 */
export function isCorroboratedOrMajor(e: RankableEvent): boolean {
  if (e.independentOrigins >= 2 || e.confirmedCount > 0) return true;
  // The single-source exception is for hard news only; thematic stories need corroboration
  if (e.section !== "nacional" && e.section !== "internacional") return false;
  return e.signals?.impacto === "alto" && e.signals?.consecuencia === "alto";
}

function byScoreThenRecency(a: RankedEvent, b: RankedEvent): number {
  if (b.score !== a.score) return b.score - a.score;
  return a.hoursSinceUpdate - b.hoursSinceUpdate;
}

/**
 * True when two headlines of the same section tell the same story (≥ 4 shared significant words
 * covering 55% of the shorter one). Last line of defence against duplicated events (§3.3 fusión).
 */
export function isNearDuplicateHeadline(a: string, b: string): boolean {
  const ta = tokenizeSignificant(a);
  const tb = tokenizeSignificant(b);
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared += 1;
  return shared >= 4 && shared / Math.max(1, Math.min(ta.size, tb.size)) >= 0.55;
}

function dropNearDuplicates(sorted: RankedEvent[]): RankedEvent[] {
  const kept: RankedEvent[] = [];
  for (const e of sorted) {
    const duplicate =
      e.headline &&
      kept.some((k) => k.section === e.section && k.headline && isNearDuplicateHeadline(k.headline, e.headline!));
    if (!duplicate) kept.push(e);
  }
  return kept;
}

export function rankEditionEvents(events: RankableEvent[], nowMs: number = Date.now()): RankedEdition {
  // Highest-scoring version of a duplicated story wins
  const ranked = dropNearDuplicates(events.map((e) => scoreEvent(e, nowMs)).sort(byScoreThenRecency));

  // «Avisos»: never duplicated in «Destacadas» (§4.1)
  const alerts = ranked.filter((e) => e.qualifiesForAlert).slice(0, RANKING_LIMITS.maxAlerts);
  const alertIds = new Set(alerts.map((e) => e.id));

  // Single list ordered by importance, only above the threshold and still current (§4.1)
  const front = ranked
    .filter(
      (e) =>
        !alertIds.has(e.id) &&
        e.score >= IMPORTANCE_WEIGHTS.frontPageThreshold &&
        e.hoursSinceUpdate <= RANKING_LIMITS.frontMaxAgeHours &&
        isCorroboratedOrMajor(e)
    )
    .slice(0, RANKING_LIMITS.maxFront);

  // «Destacadas»: 3 to 7, never padded on quiet days beyond the stories that exist
  const strong = front.filter((e) => e.score >= IMPORTANCE_WEIGHTS.featuredThreshold).length;
  const featuredCount = Math.min(
    front.length,
    Math.max(RANKING_LIMITS.minFeatured, Math.min(RANKING_LIMITS.maxFeatured, strong))
  );

  const featured = front.slice(0, featuredCount);
  const compact = front.slice(featuredCount);

  const sections: Record<SectionSlug, RankedEvent[]> = {
    nacional: [],
    internacional: [],
    economia: [],
    tecnologia: [],
    ciencia: [],
    cultura: [],
  };
  for (const e of ranked) {
    const list = sections[e.section];
    if (list && list.length < RANKING_LIMITS.maxPerSection) {
      list.push(e);
    }
  }

  // «El resto del día»: the river of the day — what fell off the top list and what never made it,
  // ordered by its latest substantial update so new arrivals appear on top
  const shownIds = new Set([...alertIds, ...front.map((e) => e.id)]);
  const day = ranked
    .filter((e) => !shownIds.has(e.id) && e.hoursSinceUpdate <= RANKING_LIMITS.dayWindowHours)
    .sort((a, b) => a.hoursSinceUpdate - b.hoursSinceUpdate)
    .slice(0, RANKING_LIMITS.maxDay);

  return { alerts, featured, compact, sections, day };
}

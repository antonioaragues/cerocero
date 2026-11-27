import type { EventSignals, SectionSlug } from "../types.ts";
import { computeImportanceScore, IMPORTANCE_WEIGHTS } from "../verification/scoring.ts";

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
}

export const RANKING_LIMITS = {
  maxAlerts: 3,
  minFeatured: 3,
  maxFeatured: 7,
  maxFront: 20,
  maxPerSection: 12,
  /** Events without substantial updates for longer than this leave the front page (sections keep them) */
  frontMaxAgeHours: 36,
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

function byScoreThenRecency(a: RankedEvent, b: RankedEvent): number {
  if (b.score !== a.score) return b.score - a.score;
  return a.hoursSinceUpdate - b.hoursSinceUpdate;
}

export function rankEditionEvents(events: RankableEvent[], nowMs: number = Date.now()): RankedEdition {
  const ranked = events.map((e) => scoreEvent(e, nowMs)).sort(byScoreThenRecency);

  // «Avisos»: never duplicated in «Destacadas» (§4.1)
  const alerts = ranked.filter((e) => e.qualifiesForAlert).slice(0, RANKING_LIMITS.maxAlerts);
  const alertIds = new Set(alerts.map((e) => e.id));

  // Single list ordered by importance, only above the threshold and still current (§4.1)
  const front = ranked
    .filter(
      (e) =>
        !alertIds.has(e.id) &&
        e.score >= IMPORTANCE_WEIGHTS.frontPageThreshold &&
        e.hoursSinceUpdate <= RANKING_LIMITS.frontMaxAgeHours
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
  };
  for (const e of ranked) {
    const list = sections[e.section];
    if (list && list.length < RANKING_LIMITS.maxPerSection) {
      list.push(e);
    }
  }

  return { alerts, featured, compact, sections };
}

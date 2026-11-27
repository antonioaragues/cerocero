import type { ImportanceBreakdown, ImportanceSignals, SignalLevel } from "../types.ts";

/**
 * Deterministic importance formula (§3.5) and live-mode burst detector (§7).
 * Weights are isolated here so they can be calibrated against real news editions (§10).
 */

const LEVEL_POINTS: Record<SignalLevel, number> = {
  alto: 1.0,
  medio: 0.55,
  bajo: 0.2,
  ninguno: 0,
};

export const IMPORTANCE_WEIGHTS = {
  impacto: 28,
  consecuencia: 24,
  cobertura: 26,
  utilidadInmediata: 14,
  actividad: 12,
  halfLifeHours: 12,
  penaltyNoConfirmedClaim: 16,
  penaltyStatementOnlyControversy: 16,
  /** Extra penalty for a story told by a single origin with nothing confirmed */
  penaltySingleUnconfirmedOrigin: 10,
  // Low enough for a serious story attributed to a single identifiable source (§3.2 «Noticias en desarrollo»)
  frontPageThreshold: 22,
  /** Minimum score for a story to be shown with a summary in «Destacadas» (§4.1) */
  featuredThreshold: 48,
  alertUtilidadThreshold: 12,
} as const;

/** Event categories allowed in the «Avisos» ribbon (§4.1). */
const ALERT_ELIGIBLE_CATEGORIES = new Set([
  "meteorologia",
  "transporte",
  "huelga",
  "emergencia",
  "salud_publica",
  "suministros",
]);

export function isAlertEligibleCategory(category: string | null | undefined): boolean {
  return Boolean(category && ALERT_ELIGIBLE_CATEGORIES.has(category));
}

export function computeImportanceScore(signals: ImportanceSignals): ImportanceBreakdown {
  const impacto = LEVEL_POINTS[signals.impacto] * IMPORTANCE_WEIGHTS.impacto;
  const consecuencia = LEVEL_POINTS[signals.consecuencia] * IMPORTANCE_WEIGHTS.consecuencia;

  // Logarithmic coverage curve: 1 origin -> low, 3 -> mid, 8+ -> saturated max
  const normalizedOrigins = Math.min(1, Math.log2(Math.max(1, signals.independentOrigins)) / Math.log2(8));
  const cobertura = normalizedOrigins * IMPORTANCE_WEIGHTS.cobertura;

  const utilidadInmediata =
    LEVEL_POINTS[signals.utilidadInmediata] * IMPORTANCE_WEIGHTS.utilidadInmediata;

  // Activity decays by half every ~12 hours without substantial updates (§3.5)
  const decayFactor = Math.pow(
    0.5,
    Math.max(0, signals.hoursSinceLastUpdate) / IMPORTANCE_WEIGHTS.halfLifeHours
  );
  const actividad = decayFactor * IMPORTANCE_WEIGHTS.actividad;

  let penalizacion = 0;
  if (!signals.hasConfirmedClaim) {
    penalizacion += IMPORTANCE_WEIGHTS.penaltyNoConfirmedClaim;
  }
  if (signals.isStatementOnlyControversy) {
    penalizacion += IMPORTANCE_WEIGHTS.penaltyStatementOnlyControversy;
  }
  if (signals.independentOrigins <= 1 && !signals.hasConfirmedClaim) {
    penalizacion += IMPORTANCE_WEIGHTS.penaltySingleUnconfirmedOrigin;
  }

  const rawScore = impacto + consecuencia + cobertura + utilidadInmediata + actividad - penalizacion;
  const score = Math.max(0, Math.round(rawScore * 10) / 10);

  return {
    score,
    qualifiesForFrontPage: score >= IMPORTANCE_WEIGHTS.frontPageThreshold,
    qualifiesForAlert:
      signals.utilidadInmediata === "alto" &&
      signals.hasConfirmedClaim &&
      isAlertEligibleCategory(signals.alertCategory) &&
      utilidadInmediata >= IMPORTANCE_WEIGHTS.alertUtilidadThreshold,
    components: {
      impacto: Math.round(impacto * 10) / 10,
      consecuencia: Math.round(consecuencia * 10) / 10,
      cobertura: Math.round(cobertura * 10) / 10,
      utilidadInmediata: Math.round(utilidadInmediata * 10) / 10,
      actividad: Math.round(actividad * 10) / 10,
      penalizacion,
    },
  };
}

export interface LiveModeTriggerInput {
  hasHighUrgencyLevelAAlert: boolean;
  newIndependentOriginsInLast15Min: number;
  impacto: SignalLevel;
}

/**
 * §7 Automatic Live / Critical mode trigger (e.g. terrorist attack, red AEMET alert, major outage).
 */
export function shouldActivateLiveMode(input: LiveModeTriggerInput): {
  activate: boolean;
  reason?: string;
} {
  if (input.hasHighUrgencyLevelAAlert) {
    return {
      activate: true,
      reason: "Alerta oficial grave de nivel A",
    };
  }

  if (input.newIndependentOriginsInLast15Min >= 3 && input.impacto === "alto") {
    return {
      activate: true,
      reason: `Convergencia rápida: ${input.newIndependentOriginsInLast15Min} orígenes independientes en 15 min con alto impacto`,
    };
  }

  return { activate: false };
}

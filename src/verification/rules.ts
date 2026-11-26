import type {
  ClaimEvaluationInput,
  ClaimEvaluationResult,
  ClaimState,
  EvidenceInput,
} from "../types.ts";

/**
 * Deterministic editorial rules engine (§3.1, §3.2, §3.4).
 * The LLM never decides truth: states are computed strictly from verified evidence.
 */

function countIndependentOrigins(items: EvidenceInput[]): number {
  const origins = new Set<string>();
  for (const item of items) {
    origins.add(item.originKey.trim().toLowerCase());
  }
  return origins.size;
}

/**
 * Effective proof level after applying §3.1 Competence Rule:
 * An official/primary source (level A) only acts as level A for a FACT when isCompetent === true.
 * Otherwise it documents a statement (downgraded to B for factual weight).
 */
function effectiveLevelForFact(item: EvidenceInput): "A" | "B" | "C" | "D" {
  if (item.level === "A" && !item.isCompetent) {
    return "B";
  }
  return item.level;
}

export function evaluateClaimState(input: ClaimEvaluationInput): ClaimEvaluationResult {
  // Editorial self-correction always takes precedence (§3.2)
  if (input.manualCorrection) {
    return {
      state: "corregida",
      supportingIndependentCount: 0,
      contradictingIndependentCount: 0,
      hasCompetentASupport: false,
      hasCompetentAContradiction: false,
      reason: `Corrección de la redacción: ${input.manualCorrection.note}`,
    };
  }

  // Discard unverified literal quotes (§1.3) and level D rumors (§3.1 / §3.2)
  const validEvidence = input.evidence.filter(
    (e) => e.verifiedLiteral && e.level !== "D"
  );

  if (validEvidence.length === 0) {
    return {
      state: "abierta",
      supportingIndependentCount: 0,
      contradictingIndependentCount: 0,
      hasCompetentASupport: false,
      hasCompetentAContradiction: false,
      reason: "Sin pruebas verificadas de nivel A, B o C",
    };
  }

  const supporting = validEvidence.filter((e) => e.stance === "apoya");
  const contradicting = validEvidence.filter((e) => e.stance === "contradice");

  const supportOrigins = countIndependentOrigins(supporting);
  const contradictOrigins = countIndependentOrigins(contradicting);

  // §3.2 Fact vs. Statement separation:
  // Statements ("X afirmó que...") stay attributed (or disputed when opposing accounts conflict)
  // and are never promoted to confirmed underlying facts merely by multi-outlet repetition.
  if (input.kind === "declaracion") {
    if (supporting.length > 0 && contradicting.length > 0) {
      return {
        state: "en_disputa",
        supportingIndependentCount: supportOrigins,
        contradictingIndependentCount: contradictOrigins,
        hasCompetentASupport: false,
        hasCompetentAContradiction: false,
        reason: "Declaraciones incompatibles entre fuentes verificadas",
      };
    }

    return {
      state: "atribuida",
      supportingIndependentCount: supportOrigins,
      contradictingIndependentCount: contradictOrigins,
      hasCompetentASupport: false,
      hasCompetentAContradiction: false,
      reason: input.speaker
        ? `Declaración atribuida a ${input.speaker}`
        : "Declaración atribuida a una fuente identificable",
    };
  }

  // Fact evaluation (§3.1 & §3.2)
  const hasCompetentASupport = supporting.some((e) => effectiveLevelForFact(e) === "A");
  const hasCompetentAContradiction = contradicting.some((e) => effectiveLevelForFact(e) === "A");

  const independentBSupport = countIndependentOrigins(
    supporting.filter((e) => {
      const lvl = effectiveLevelForFact(e);
      return lvl === "A" || lvl === "B";
    })
  );

  const independentBContradiction = countIndependentOrigins(
    contradicting.filter((e) => {
      const lvl = effectiveLevelForFact(e);
      return lvl === "A" || lvl === "B";
    })
  );

  // Precedence rule 1: Direct conflict between two competent primary sources -> En disputa
  if (hasCompetentASupport && hasCompetentAContradiction) {
    return {
      state: "en_disputa",
      supportingIndependentCount: supportOrigins,
      contradictingIndependentCount: contradictOrigins,
      hasCompetentASupport,
      hasCompetentAContradiction,
      reason: "Versiones contradictorias entre fuentes primarias competentes (nivel A)",
    };
  }

  // Precedence rule 2: Competent primary A contradicts a claim backed only by B/C -> Desmentida
  if (hasCompetentAContradiction && !hasCompetentASupport) {
    return {
      state: "desmentida",
      supportingIndependentCount: supportOrigins,
      contradictingIndependentCount: contradictOrigins,
      hasCompetentASupport,
      hasCompetentAContradiction,
      reason: "Contradicha por una prueba primaria competente (nivel A)",
    };
  }

  // Precedence rule 3: Competent primary A supports vs >=2 independent B contradict -> En disputa
  if (hasCompetentASupport && independentBContradiction >= 2) {
    return {
      state: "en_disputa",
      supportingIndependentCount: supportOrigins,
      contradictingIndependentCount: contradictOrigins,
      hasCompetentASupport,
      hasCompetentAContradiction,
      reason: "Fuente primaria A contradicha por dos o más informaciones propias independientes",
    };
  }

  // Precedence rule 4: Competent primary A supports (no credible multi-B contradiction) -> Confirmada
  if (hasCompetentASupport) {
    return {
      state: "confirmada",
      supportingIndependentCount: supportOrigins,
      contradictingIndependentCount: contradictOrigins,
      hasCompetentASupport,
      hasCompetentAContradiction,
      reason: "Confirmada por prueba primaria competente (nivel A)",
    };
  }

  // Precedence rule 5: Contradictory B-level independent reports on both sides -> En disputa
  if (independentBSupport >= 1 && independentBContradiction >= 1) {
    return {
      state: "en_disputa",
      supportingIndependentCount: supportOrigins,
      contradictingIndependentCount: contradictOrigins,
      hasCompetentASupport,
      hasCompetentAContradiction,
      reason: "Versiones incompatibles entre informaciones propias independientes (nivel B)",
    };
  }

  // Precedence rule 6: Two independent B contradict with no B support -> Desmentida
  if (independentBContradiction >= 2 && independentBSupport === 0) {
    return {
      state: "desmentida",
      supportingIndependentCount: supportOrigins,
      contradictingIndependentCount: contradictOrigins,
      hasCompetentASupport,
      hasCompetentAContradiction,
      reason: "Desmentida por dos o más informaciones propias independientes (nivel B)",
    };
  }

  // Precedence rule 7: Two or more independent B support -> Confirmada
  if (independentBSupport >= 2) {
    return {
      state: "confirmada",
      supportingIndependentCount: supportOrigins,
      contradictingIndependentCount: contradictOrigins,
      hasCompetentASupport,
      hasCompetentAContradiction,
      reason: "Confirmada por dos o más informaciones propias independientes (nivel B)",
    };
  }

  // Single B source, or multiple C reproductions of the same wire/anonymous source -> Atribuida
  if (supporting.length > 0 || contradicting.length > 0) {
    return {
      state: "atribuida",
      supportingIndependentCount: supportOrigins,
      contradictingIndependentCount: contradictOrigins,
      hasCompetentASupport,
      hasCompetentAContradiction,
      reason: "Respaldada por una sola fuente o solo reproducciones de nivel C",
    };
  }

  return {
    state: "abierta",
    supportingIndependentCount: 0,
    contradictingIndependentCount: 0,
    hasCompetentASupport: false,
    hasCompetentAContradiction: false,
    reason: "Sin pruebas concluyentes",
  };
}

export interface ClaimSnapshot {
  id: string;
  text: string;
  kind: "hecho" | "declaracion";
  state: ClaimState;
}

export interface SubstantialUpdateResult {
  isSubstantial: boolean;
  reasons: string[];
}

/**
 * Deterministic §3.4 detector: decides whether a story has a substantial update
 * that warrants re-drafting and surfacing in "Desde tu última visita".
 * Media repetition and wire rewrites do NOT trigger a substantial update.
 */
export function detectSubstantialUpdate(
  previous: ClaimSnapshot[],
  next: ClaimSnapshot[]
): SubstantialUpdateResult {
  const prevById = new Map(previous.map((c) => [c.id, c]));
  const reasons: string[] = [];

  for (const claim of next) {
    const old = prevById.get(claim.id);

    if (!old) {
      if (claim.state === "confirmada") {
        reasons.push(`Nueva afirmación confirmada: ${claim.text}`);
      } else if (claim.kind === "declaracion" && claim.state === "atribuida") {
        reasons.push(`Nueva declaración de protagonista: ${claim.text}`);
      } else if (claim.state === "en_disputa") {
        reasons.push(`Nueva cuestión en disputa: ${claim.text}`);
      }
      continue;
    }

    if (old.state !== claim.state) {
      const meaningfulTransition =
        (old.state === "atribuida" && claim.state === "confirmada") ||
        (old.state === "abierta" && (claim.state === "confirmada" || claim.state === "atribuida")) ||
        claim.state === "desmentida" ||
        claim.state === "corregida" ||
        claim.state === "en_disputa";

      if (meaningfulTransition) {
        reasons.push(`Cambio de estado (${old.state} → ${claim.state}): ${claim.text}`);
      }
    }
  }

  return {
    isSubstantial: reasons.length > 0,
    reasons,
  };
}

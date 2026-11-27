import { describe, expect, it } from "vitest";
import { computeImportanceScore, shouldActivateLiveMode } from "../src/verification/scoring.ts";

describe("computeImportanceScore (§3.5)", () => {
  it("scores high-impact confirmed news with broad independent coverage above front-page threshold", () => {
    const result = computeImportanceScore({
      impacto: "alto",
      consecuencia: "alto",
      utilidadInmediata: "medio",
      independentOrigins: 6,
      hoursSinceLastUpdate: 1,
      hasConfirmedClaim: true,
      isStatementOnlyControversy: false,
    });
    expect(result.qualifiesForFrontPage).toBe(true);
    expect(result.score).toBeGreaterThan(70);
  });

  it("penalizes unconfirmed statement-only controversies below front-page threshold", () => {
    const result = computeImportanceScore({
      impacto: "bajo",
      consecuencia: "ninguno",
      utilidadInmediata: "ninguno",
      independentOrigins: 4,
      hoursSinceLastUpdate: 2,
      hasConfirmedClaim: false,
      isStatementOnlyControversy: true,
    });
    expect(result.qualifiesForFrontPage).toBe(false);
    expect(result.components.penalizacion).toBeGreaterThan(0);
  });

  it("decays activity by half every 12 hours without substantial updates", () => {
    const fresh = computeImportanceScore({
      impacto: "medio",
      consecuencia: "medio",
      utilidadInmediata: "ninguno",
      independentOrigins: 3,
      hoursSinceLastUpdate: 0,
      hasConfirmedClaim: true,
      isStatementOnlyControversy: false,
    });
    const after12h = computeImportanceScore({
      impacto: "medio",
      consecuencia: "medio",
      utilidadInmediata: "ninguno",
      independentOrigins: 3,
      hoursSinceLastUpdate: 12,
      hasConfirmedClaim: true,
      isStatementOnlyControversy: false,
    });
    expect(after12h.components.actividad).toBeCloseTo(fresh.components.actividad / 2, 1);
  });
});

describe("alert eligibility (§4.1 «Avisos»)", () => {
  const urgent = {
    impacto: "alto" as const,
    consecuencia: "alto" as const,
    utilidadInmediata: "alto" as const,
    independentOrigins: 2,
    hoursSinceLastUpdate: 0,
    hasConfirmedClaim: true,
    isStatementOnlyControversy: false,
  };

  it("qualifies a confirmed, urgent notice in an eligible category", () => {
    expect(computeImportanceScore({ ...urgent, alertCategory: "meteorologia" }).qualifiesForAlert).toBe(true);
  });

  it("rejects urgent-looking items without an eligible category (e.g. routine BOE norms)", () => {
    expect(computeImportanceScore({ ...urgent, alertCategory: "ninguno" }).qualifiesForAlert).toBe(false);
    expect(computeImportanceScore({ ...urgent }).qualifiesForAlert).toBe(false);
  });

  it("rejects unconfirmed notices", () => {
    expect(
      computeImportanceScore({ ...urgent, alertCategory: "huelga", hasConfirmedClaim: false }).qualifiesForAlert
    ).toBe(false);
  });

  it("penalizes a single unconfirmed origin more than corroborated coverage", () => {
    const single = computeImportanceScore({ ...urgent, independentOrigins: 1, hasConfirmedClaim: false });
    const corroborated = computeImportanceScore({ ...urgent, independentOrigins: 3, hasConfirmedClaim: true });
    expect(corroborated.score - single.score).toBeGreaterThan(30);
  });
});

describe("shouldActivateLiveMode (§7)", () => {
  it("activates immediately on high-urgency level A alert", () => {
    expect(
      shouldActivateLiveMode({
        hasHighUrgencyLevelAAlert: true,
        newIndependentOriginsInLast15Min: 1,
        impacto: "medio",
      }).activate
    ).toBe(true);
  });

  it("activates on rapid burst of >=3 independent origins with high impact", () => {
    expect(
      shouldActivateLiveMode({
        hasHighUrgencyLevelAAlert: false,
        newIndependentOriginsInLast15Min: 3,
        impacto: "alto",
      }).activate
    ).toBe(true);
  });

  it("stays inactive for routine low-impact news", () => {
    expect(
      shouldActivateLiveMode({
        hasHighUrgencyLevelAAlert: false,
        newIndependentOriginsInLast15Min: 4,
        impacto: "bajo",
      }).activate
    ).toBe(false);
  });
});

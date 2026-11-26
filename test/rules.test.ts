import { describe, expect, it } from "vitest";
import { detectSubstantialUpdate, evaluateClaimState } from "../src/verification/rules.ts";
import type { EvidenceInput } from "../src/types.ts";

function makeEvidence(overrides: Partial<EvidenceInput> = {}): EvidenceInput {
  return {
    sourceId: "rtve",
    documentId: "doc-1",
    literalQuote: "Fragmento literal suficientemente largo para pasar validación.",
    level: "B",
    stance: "apoya",
    isCompetent: false,
    originKey: "source:rtve",
    verifiedLiteral: true,
    ...overrides,
  };
}

describe("evaluateClaimState (§3.1 & §3.2)", () => {
  it("confirms a fact with a single competent primary source (level A)", () => {
    const res = evaluateClaimState({
      text: "El Congreso aprobó la reforma con 194 votos a favor",
      kind: "hecho",
      evidence: [
        makeEvidence({
          sourceId: "congreso",
          level: "A",
          isCompetent: true,
          originKey: "source:congreso",
        }),
      ],
    });
    expect(res.state).toBe("confirmada");
  });

  it("applies the competence rule: non-competent level A does NOT confirm a fact alone", () => {
    const res = evaluateClaimState({
      text: "Las averías se deben a causas externas a la infraestructura",
      kind: "hecho",
      evidence: [
        makeEvidence({
          sourceId: "adif",
          level: "A",
          isCompetent: false,
          originKey: "source:adif",
        }),
      ],
    });
    expect(res.state).toBe("atribuida");
  });

  it("confirms a fact with two independent level B reports", () => {
    const res = evaluateClaimState({
      text: "Los sindicatos preparan una nueva propuesta técnica",
      kind: "hecho",
      evidence: [
        makeEvidence({ sourceId: "elpais", originKey: "source:elpais", level: "B" }),
        makeEvidence({ sourceId: "cadenaser", originKey: "source:cadenaser", level: "B" }),
      ],
    });
    expect(res.state).toBe("confirmada");
  });

  it("does NOT confirm when two outlets reproduce the same wire (independence rule)", () => {
    const res = evaluateClaimState({
      text: "Dos medios reproducen el mismo despacho de EFE",
      kind: "hecho",
      evidence: [
        makeEvidence({ sourceId: "20minutos", originKey: "wire:efe", level: "C" }),
        makeEvidence({ sourceId: "lavanguardia", originKey: "wire:efe", level: "C" }),
      ],
    });
    expect(res.state).toBe("atribuida");
  });

  it("never promotes statements (declaracion) to confirmed facts regardless of outlet count", () => {
    const res = evaluateClaimState({
      text: "Las averías bajarán un 30% en dos años",
      kind: "declaracion",
      speaker: "Ministerio de Transportes",
      evidence: [
        makeEvidence({ sourceId: "elpais", originKey: "source:elpais", level: "B" }),
        makeEvidence({ sourceId: "rtve", originKey: "source:rtve", level: "B" }),
        makeEvidence({ sourceId: "transportes", originKey: "source:transportes", level: "A", isCompetent: true }),
      ],
    });
    expect(res.state).toBe("atribuida");
  });

  it("marks desmentida when a competent level A source contradicts B/C reports", () => {
    const res = evaluateClaimState({
      text: "La línea C-5 permanece cerrada toda la semana",
      kind: "hecho",
      evidence: [
        makeEvidence({ sourceId: "medio1", originKey: "source:medio1", level: "B", stance: "apoya" }),
        makeEvidence({
          sourceId: "adif",
          originKey: "source:adif",
          level: "A",
          isCompetent: true,
          stance: "contradice",
        }),
      ],
    });
    expect(res.state).toBe("desmentida");
  });

  it("marks en_disputa when independent level B sources contradict each other", () => {
    const res = evaluateClaimState({
      text: "El presupuesto cubre la renovación de subestaciones",
      kind: "hecho",
      evidence: [
        makeEvidence({ sourceId: "medio1", originKey: "source:medio1", level: "B", stance: "apoya" }),
        makeEvidence({ sourceId: "medio2", originKey: "source:medio2", level: "B", stance: "contradice" }),
      ],
    });
    expect(res.state).toBe("en_disputa");
  });

  it("ignores unverified literal quotes and level D rumors", () => {
    const res = evaluateClaimState({
      text: "Rumor sin verificar",
      kind: "hecho",
      evidence: [
        makeEvidence({ level: "D", originKey: "social:anon" }),
        makeEvidence({ level: "A", isCompetent: true, verifiedLiteral: false }),
      ],
    });
    expect(res.state).toBe("abierta");
  });
});

describe("detectSubstantialUpdate (§3.4)", () => {
  it("flags atribuida -> confirmada as a substantial update", () => {
    const result = detectSubstantialUpdate(
      [{ id: "c1", text: "IPC baja al 2,4%", kind: "hecho", state: "atribuida" }],
      [{ id: "c1", text: "IPC baja al 2,4%", kind: "hecho", state: "confirmada" }]
    );
    expect(result.isSubstantial).toBe(true);
  });

  it("does NOT flag unchanged claims (media repetition only)", () => {
    const result = detectSubstantialUpdate(
      [{ id: "c1", text: "IPC baja al 2,4%", kind: "hecho", state: "confirmada" }],
      [{ id: "c1", text: "IPC baja al 2,4%", kind: "hecho", state: "confirmada" }]
    );
    expect(result.isSubstantial).toBe(false);
  });
});

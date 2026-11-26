import { describe, expect, it } from "vitest";
import {
  findMatchingClaim,
  rankLexicalEventCandidates,
  slugifyHeadline,
} from "../src/verification/clustering.ts";

describe("clustering & claim matching (§3.3)", () => {
  it("ranks matching Spanish active events despite accent differences", () => {
    const active = [
      {
        id: "ev-ipc",
        headline: "El IPC se modera al 2,4% en noviembre por el abaratamiento de la electricidad",
        summary: "El INE confirma cuatro décimas menos que en octubre.",
        section: "economia",
      },
      {
        id: "ev-cercanias",
        headline: "El Congreso aprueba la reforma ferroviaria para Cercanías y Rodalies",
        summary: "Adif publicará informes mensuales de incidencias desde marzo.",
        section: "nacional",
      },
    ];

    const matches = rankLexicalEventCandidates(
      "Reforma ferroviaria aprobada en el Congreso obliga a Adif en Cercanias",
      active
    );

    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0]?.id).toBe("ev-cercanias");
  });

  it("matches corroborating claims of the same kind so independent sources combine", () => {
    const existing = [
      {
        id: "claim-1",
        text: "El Congreso aprobó la reforma ferroviaria con 194 votos a favor",
        kind: "hecho" as const,
      },
      {
        id: "claim-2",
        text: "Las averías bajarán un 30% en dos años según el Ministerio",
        kind: "declaracion" as const,
      },
    ];

    const matchedFact = findMatchingClaim(
      "La reforma ferroviaria fue aprobada en el Congreso con 194 votos a favor",
      "hecho",
      existing
    );
    expect(matchedFact?.id).toBe("claim-1");

    // Must not mix a declaracion with a hecho
    const wrongKind = findMatchingClaim(
      "El Congreso aprobó la reforma ferroviaria con 194 votos a favor",
      "declaracion",
      existing
    );
    expect(wrongKind).toBeNull();
  });

  it("slugifies headlines with Spanish diacritics cleanly", () => {
    expect(slugifyHeadline("España aprueba la reforma de Cercanías en 2027")).toBe(
      "espana-aprueba-la-reforma-de-cercanias-en-2027"
    );
  });
});

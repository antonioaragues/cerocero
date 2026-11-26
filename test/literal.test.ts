import { describe, expect, it } from "vitest";
import { verifyLiteralQuote } from "../src/verification/literal.ts";

describe("verifyLiteralQuote (§1.3 & §3.2)", () => {
  it("verifies an exact Spanish quote inside the source document", () => {
    const doc =
      "El pleno del Congreso aprobó la reforma ferroviaria con 194 votos a favor, 138 en contra y 14 abstenciones.";
    const res = verifyLiteralQuote(doc, "194 votos a favor, 138 en contra y 14 abstenciones");
    expect(res.verified).toBe(true);
  });

  it("normalizes typographic quotes, guillemets and collapsed whitespace", () => {
    const doc = "Adif señaló que   «la mayoría de los retrasos»\nresponden a obras en curso.";
    const res = verifyLiteralQuote(doc, '"la mayoría de los retrasos" responden a obras en curso');
    expect(res.verified).toBe(true);
  });

  it("verifies multilingual literal quotes in their original source language", () => {
    const frenchDoc =
      "Les plateformes invoquent un risque de réidentification que la Commission juge maîtrisable.";
    expect(
      verifyLiteralQuote(
        frenchDoc,
        "Les plateformes invoquent un risque de réidentification"
      ).verified
    ).toBe(true);
  });

  it("discards fabricated or paraphrased quotes not present verbatim", () => {
    const doc = "El INE sitúa el IPC adelantado de noviembre en el 2,4% interanual.";
    const res = verifyLiteralQuote(doc, "El INE confirma que los alimentos bajaron un 5%");
    expect(res.verified).toBe(false);
  });

  it("rejects overly short fragments", () => {
    const res = verifyLiteralQuote("El IPC bajó al 2,4%", "2,4%");
    expect(res.verified).toBe(false);
  });
});

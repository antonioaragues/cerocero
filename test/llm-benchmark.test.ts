import { describe, expect, it } from "vitest";
import { formatBenchmark, runExtractionBenchmark, type BenchmarkDocument } from "../src/llm/benchmark.ts";
import type { LlmCallRecord, LlmClient } from "../src/ports/llm.ts";

const doc = (id: string, rawText: string): BenchmarkDocument => ({
  id,
  title: `Titular ${id}`,
  rawText,
  source_name: "Fuente",
  source_kind: "medio",
  default_level: "B",
  detected_origin: null,
  url: `https://example.org/${id}`,
});

const claim = (quote: string) => ({
  textEs: "Afirmación extraída del documento",
  kind: "hecho",
  speaker: null,
  literalQuote: quote,
  stance: "apoya",
  suggestedLevel: "B",
  isCompetentPrimary: false,
});

/** A fake model whose answer depends on the document; records calls like the real router. */
function fakeClient(answer: (prompt: string) => unknown, cost?: number) {
  const calls: LlmCallRecord[] = [];
  const llm: LlmClient = {
    isConfigured: () => true,
    async generateJson(request) {
      const data = answer(request.userPrompt);
      if (data instanceof Error) {
        calls.push({ task: "extraction", provider: "x", ok: false, error: data.message, latencyMs: 10 });
        throw data;
      }
      calls.push({ task: "extraction", provider: "x", model: "m", ok: true, latencyMs: 1000, costUsd: cost, usage: { promptTokens: 100, completionTokens: 50 } });
      return { data: request.zodSchema.parse(data), provider: "x", modelUsed: "m", costUsd: cost };
    },
  };
  return { llm, calls };
}

const signals = { impacto: "medio", consecuencia: "bajo", utilidadInmediata: "ninguno", alertCategory: "ninguno", isStatementOnlyControversy: false };
const answer = (claims: unknown[]) => ({ section: "nacional", eventTopicHint: "Tema", claims, signals });

describe("runExtractionBenchmark", () => {
  const documents = [doc("a", "El Gobierno aprobó el decreto el martes."), doc("b", "La inflación bajó al 2,4% en noviembre.")];

  it("counts valid answers and claims whose quote is really in the document", async () => {
    const good = fakeClient(
      (prompt) => ({
        ...answer(prompt.includes("decreto") ? [claim("aprobó el decreto"), claim("frase inventada")] : [claim("bajó al 2,4%")]),
      }),
      0.001
    );
    const [result] = await runExtractionBenchmark(documents, [{ label: "bueno", ...good }]);
    expect(result).toMatchObject({
      label: "bueno",
      validAnswers: 2,
      failures: 0,
      claims: 3,
      verifiedClaims: 2,
      verifiedRate: 0.667,
      avgLatencyMs: 1000,
      promptTokens: 200,
      costUsd: 0.002,
      costPerVerifiedClaimUsd: 0.001,
    });
  });

  it("records failures and leaves cost unknown when the provider does not report it", async () => {
    const flaky = fakeClient((prompt) => (prompt.includes("decreto") ? new Error("HTTP 503") : answer([])));
    const [result] = await runExtractionBenchmark(documents, [{ label: "inestable", ...flaky }]);
    expect(result).toMatchObject({ validAnswers: 1, failures: 1, costUsd: null, costPerVerifiedClaimUsd: null });
    expect(result?.errors[0]).toContain("HTTP 503");
  });

  it("prints a readable table", async () => {
    const results = await runExtractionBenchmark(documents, [{ label: "openai:gpt-5-mini", ...fakeClient(() => answer([]), 0) }]);
    const table = formatBenchmark(results);
    expect(table).toContain("openai:gpt-5-mini");
    expect(table).toContain("2/2");
  });
});

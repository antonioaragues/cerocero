import type { LlmCallRecord, LlmClient } from "../ports/llm.ts";
import { EXTRACTED_CLAIMS_JSON_SCHEMA, EXTRACTION_SYSTEM_PROMPT, ExtractedClaimsSchema } from "./prompts.ts";
import { extractionUserPrompt, type ExtractionDocument } from "../pipeline/extract.ts";
import { verifyLiteralQuote } from "../verification/literal.ts";

/**
 * Provider benchmark (roadmap §7): the same real documents go through each candidate model with
 * the production extraction prompt, and we compare what matters for cerocero — valid answers,
 * claims whose verbatim quote is really in the document (§1.3), latency and cost.
 */
export interface BenchmarkDocument extends ExtractionDocument {
  id: string;
  title: string;
  rawText: string;
}

export interface BenchmarkCandidate {
  /** What is being measured, e.g. `openai:gpt-5-mini` */
  label: string;
  llm: LlmClient;
  /** Receives the client's call records (wire it as the client's onCall) */
  calls: LlmCallRecord[];
}

export interface CandidateResult {
  label: string;
  documents: number;
  validAnswers: number;
  failures: number;
  claims: number;
  verifiedClaims: number;
  /** Share of extracted claims whose literal quote is found in the document */
  verifiedRate: number;
  avgLatencyMs: number;
  promptTokens: number;
  completionTokens: number;
  /** Null when the provider does not report cost and no price is configured */
  costUsd: number | null;
  costPerVerifiedClaimUsd: number | null;
  errors: string[];
}

const round = (n: number, digits = 6) => Math.round(n * 10 ** digits) / 10 ** digits;

export async function runExtractionBenchmark(
  documents: BenchmarkDocument[],
  candidates: BenchmarkCandidate[],
  options: { concurrency?: number } = {}
): Promise<CandidateResult[]> {
  const concurrency = options.concurrency ?? 3;
  const results: CandidateResult[] = [];

  for (const candidate of candidates) {
    let validAnswers = 0;
    let claims = 0;
    let verifiedClaims = 0;
    const errors: string[] = [];

    for (let i = 0; i < documents.length; i += concurrency) {
      await Promise.all(
        documents.slice(i, i + concurrency).map(async (doc) => {
          try {
            const res = await candidate.llm.generateJson({
              task: "extraction",
              systemPrompt: EXTRACTION_SYSTEM_PROMPT,
              userPrompt: extractionUserPrompt(doc.title, doc, doc.rawText),
              schemaName: "extracted_claims",
              jsonSchema: EXTRACTED_CLAIMS_JSON_SCHEMA,
              zodSchema: ExtractedClaimsSchema,
            });
            validAnswers += 1;
            claims += res.data.claims.length;
            verifiedClaims += res.data.claims.filter((c) => verifyLiteralQuote(doc.rawText, c.literalQuote).verified).length;
          } catch (err) {
            errors.push(`${doc.id}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 200));
          }
        })
      );
    }

    const ok = candidate.calls.filter((c) => c.ok);
    const knownCost = ok.filter((c) => c.costUsd !== undefined);
    const costUsd = ok.length > 0 && knownCost.length === ok.length ? round(knownCost.reduce((n, c) => n + c.costUsd!, 0)) : null;
    results.push({
      label: candidate.label,
      documents: documents.length,
      validAnswers,
      failures: documents.length - validAnswers,
      claims,
      verifiedClaims,
      verifiedRate: claims ? round(verifiedClaims / claims, 3) : 0,
      avgLatencyMs: ok.length ? Math.round(ok.reduce((n, c) => n + c.latencyMs, 0) / ok.length) : 0,
      promptTokens: ok.reduce((n, c) => n + (c.usage?.promptTokens ?? 0), 0),
      completionTokens: ok.reduce((n, c) => n + (c.usage?.completionTokens ?? 0), 0),
      costUsd,
      costPerVerifiedClaimUsd: costUsd !== null && verifiedClaims > 0 ? round(costUsd / verifiedClaims) : null,
      errors,
    });
  }
  return results;
}

/** Plain-text table for the terminal. */
export function formatBenchmark(results: CandidateResult[]): string {
  const header = ["Modelo", "Válidas", "Afirmaciones", "Con cita literal", "% citas", "Latencia", "Coste USD", "USD/cita"];
  const rows = results.map((r) => [
    r.label,
    `${r.validAnswers}/${r.documents}`,
    String(r.claims),
    String(r.verifiedClaims),
    `${Math.round(r.verifiedRate * 100)} %`,
    `${(r.avgLatencyMs / 1000).toFixed(1)} s`,
    r.costUsd === null ? "?" : r.costUsd.toFixed(4),
    r.costPerVerifiedClaimUsd === null ? "?" : r.costPerVerifiedClaimUsd.toFixed(5),
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((row) => row[i]!.length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i]!)).join("  ");
  return [line(header), line(widths.map((w) => "-".repeat(w))), ...rows.map(line)].join("\n");
}

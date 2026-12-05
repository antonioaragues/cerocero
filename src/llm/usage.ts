import type { Database } from "../ports/database.ts";
import type { LlmCallRecord } from "../ports/llm.ts";

/** Days of LLM call history kept for comparisons. */
export const LLM_CALLS_RETENTION_DAYS = 90;

/**
 * Returns a recorder that stores every LLM attempt in `llm_calls`. Never throws: losing a usage
 * row must not fail an edition.
 */
export function llmCallRecorder(db: Database): (call: LlmCallRecord) => Promise<void> {
  return async (call) => {
    try {
      await db
        .prepare(
          `INSERT INTO llm_calls
            (created_at, task, schema_name, provider, model, ok, error, prompt_tokens, completion_tokens, cost_usd, latency_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          new Date().toISOString(),
          call.task,
          call.schemaName ?? null,
          call.provider,
          call.model ?? null,
          call.ok ? 1 : 0,
          call.error ? call.error.slice(0, 500) : null,
          call.usage?.promptTokens ?? null,
          call.usage?.completionTokens ?? null,
          call.costUsd ?? null,
          Math.round(call.latencyMs)
        )
        .run();
    } catch (err) {
      console.error(
        JSON.stringify({ event: "llm_call_record_failed", error: err instanceof Error ? err.message : String(err) })
      );
    }
  };
}

export async function pruneOldLlmCalls(db: Database): Promise<number> {
  const cutoff = new Date(Date.now() - LLM_CALLS_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const res = await db.prepare("DELETE FROM llm_calls WHERE created_at < ?").bind(cutoff).run();
  return res.meta.changes ?? 0;
}

export interface LlmUsageRow {
  task: string;
  provider: string;
  model: string | null;
  calls: number;
  failures: number;
  promptTokens: number;
  completionTokens: number;
  /** Null when no call of the group had a known cost */
  costUsd: number | null;
  /** Calls whose cost is unknown (no price configured and not reported by the provider) */
  callsWithoutCost: number;
  avgLatencyMs: number;
}

/** Usage per task, provider and model since a moment, most expensive first. */
export async function summarizeLlmUsage(db: Database, sinceIso: string): Promise<{
  since: string;
  rows: LlmUsageRow[];
  totals: { calls: number; failures: number; costUsd: number; callsWithoutCost: number };
}> {
  const res = await db
    .prepare(
      `SELECT task, provider, model,
              COUNT(*) AS calls,
              SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS failures,
              COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
              COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
              SUM(cost_usd) AS cost_usd,
              SUM(CASE WHEN ok = 1 AND cost_usd IS NULL THEN 1 ELSE 0 END) AS calls_without_cost,
              AVG(latency_ms) AS avg_latency_ms
       FROM llm_calls
       WHERE created_at >= ?
       GROUP BY task, provider, model
       ORDER BY COALESCE(SUM(cost_usd), 0) DESC, calls DESC`
    )
    .bind(sinceIso)
    .all<{
      task: string;
      provider: string;
      model: string | null;
      calls: number;
      failures: number;
      prompt_tokens: number;
      completion_tokens: number;
      cost_usd: number | null;
      calls_without_cost: number;
      avg_latency_ms: number;
    }>();

  const rows: LlmUsageRow[] = (res.results ?? []).map((r) => ({
    task: r.task,
    provider: r.provider,
    model: r.model,
    calls: Number(r.calls),
    failures: Number(r.failures),
    promptTokens: Number(r.prompt_tokens),
    completionTokens: Number(r.completion_tokens),
    costUsd: r.cost_usd === null ? null : Math.round(Number(r.cost_usd) * 1e6) / 1e6,
    callsWithoutCost: Number(r.calls_without_cost),
    avgLatencyMs: Math.round(Number(r.avg_latency_ms)),
  }));

  return {
    since: sinceIso,
    rows,
    totals: {
      calls: rows.reduce((n, r) => n + r.calls, 0),
      failures: rows.reduce((n, r) => n + r.failures, 0),
      costUsd: Math.round(rows.reduce((n, r) => n + (r.costUsd ?? 0), 0) * 1e6) / 1e6,
      callsWithoutCost: rows.reduce((n, r) => n + r.callsWithoutCost, 0),
    },
  };
}

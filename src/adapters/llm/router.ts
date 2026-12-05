import type { z } from "zod";
import type { LlmCallRecord, LlmClient, LlmJsonRequest, LlmJsonResult, LlmTask, LlmUsage } from "../../ports/llm.ts";

/** A model reached through a provider, e.g. `openrouter:deepseek/deepseek-v4.1-flash-1017`. */
export interface ModelRef {
  provider: string;
  model: string;
}

/** What each provider adapter implements. `models` is an ordered fallback list within it. */
export interface LlmProvider {
  readonly name: string;
  isConfigured(): boolean;
  generateJson<T extends z.ZodTypeAny>(
    request: LlmJsonRequest<T>,
    models: string[]
  ): Promise<LlmJsonResult<z.infer<T>>>;
}

export type LlmRoutes = Record<LlmTask, ModelRef[]>;

/** USD per million tokens, keyed by `provider:model`. */
export type LlmPrices = Record<string, { input: number; output: number }>;

export interface LlmRouterOptions {
  /** Prices used when the provider does not report the cost itself */
  prices?: LlmPrices;
  /** Called after every attempt (success or failure); awaited, must not throw */
  onCall?: (call: LlmCallRecord) => Promise<void> | void;
}

/** Providers are lowercase names; model ids may contain «/» and «:» (e.g. `…:free`). */
const PROVIDER_PREFIX = /^([a-z][a-z0-9-]*):(.+)$/;

/**
 * Parses a comma-separated chain: `openrouter:deepseek/deepseek-v4.1-flash-1017, bedrock:anthropic.claude…`.
 * Entries without a provider prefix use `defaultProvider` (OpenRouter-style ids keep working).
 */
export function parseModelChain(spec: string | undefined, defaultProvider = "openrouter"): ModelRef[] {
  if (!spec) return [];
  return spec
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const m = PROVIDER_PREFIX.exec(entry);
      // «google/gemini…:free» has a colon but its first segment is not a provider name
      return m && !m[1]!.includes("/") ? { provider: m[1]!, model: m[2]!.trim() } : { provider: defaultProvider, model: entry };
    });
}

/** Cost from configured prices; undefined when the model has no price or there are no tokens. */
export function costFromPrices(prices: LlmPrices | undefined, provider: string, model: string, usage?: LlmUsage): number | undefined {
  const price = prices?.[`${provider}:${model}`];
  if (!price || !usage || (usage.promptTokens === undefined && usage.completionTokens === undefined)) return undefined;
  return ((usage.promptTokens ?? 0) * price.input + (usage.completionTokens ?? 0) * price.output) / 1_000_000;
}

/** Consecutive models of the same provider go in one call, so the provider's own fallback is used. */
function groupByProvider(chain: ModelRef[]): Array<{ provider: string; models: string[] }> {
  const groups: Array<{ provider: string; models: string[] }> = [];
  for (const ref of chain) {
    const last = groups[groups.length - 1];
    if (last && last.provider === ref.provider) {
      if (!last.models.includes(ref.model)) last.models.push(ref.model);
    } else {
      groups.push({ provider: ref.provider, models: [ref.model] });
    }
  }
  return groups;
}

/**
 * LlmClient that routes each task through its chain of models, falling back across providers
 * when a call fails. Providers missing from `providers` or without credentials are skipped.
 * Every attempt is reported to `onCall` with tokens, cost and latency.
 */
export function createLlmRouter(routes: LlmRoutes, providers: LlmProvider[], options: LlmRouterOptions = {}): LlmClient {
  const byName = new Map(providers.map((p) => [p.name, p]));

  const usableGroups = (task: LlmTask) =>
    groupByProvider(routes[task] ?? []).filter((g) => byName.get(g.provider)?.isConfigured());

  const report = async (call: LlmCallRecord) => {
    try {
      await options.onCall?.(call);
    } catch {
      // Usage tracking never breaks a call
    }
  };

  return {
    isConfigured() {
      return (Object.keys(routes) as LlmTask[]).every((task) => usableGroups(task).length > 0);
    },

    async generateJson(request) {
      const groups = usableGroups(request.task);
      if (groups.length === 0) {
        const wanted = (routes[request.task] ?? []).map((r) => `${r.provider}:${r.model}`).join(", ") || "ninguno";
        throw new Error(`No hay ningún proveedor de LLM configurado para «${request.task}» (modelos: ${wanted})`);
      }
      let lastError: unknown;
      for (const group of groups) {
        const started = Date.now();
        try {
          const result = await byName.get(group.provider)!.generateJson(request, group.models);
          const costUsd = result.costUsd ?? costFromPrices(options.prices, result.provider, result.modelUsed, result.usage);
          await report({
            task: request.task,
            schemaName: request.schemaName,
            provider: result.provider,
            model: result.modelUsed,
            ok: true,
            usage: result.usage,
            costUsd,
            latencyMs: Date.now() - started,
          });
          return { ...result, costUsd };
        } catch (err) {
          lastError = err;
          const message = err instanceof Error ? err.message : String(err);
          await report({
            task: request.task,
            schemaName: request.schemaName,
            provider: group.provider,
            model: group.models[0],
            ok: false,
            error: message,
            latencyMs: Date.now() - started,
          });
          console.error(
            JSON.stringify({
              event: "llm_provider_failed",
              task: request.task,
              provider: group.provider,
              models: group.models,
              error: message,
            })
          );
        }
      }
      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    },
  };
}

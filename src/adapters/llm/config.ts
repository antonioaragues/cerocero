import type { LlmCallRecord, LlmClient } from "../../ports/llm.ts";
import { createBedrockProvider, type BedrockJsonMode } from "./bedrock.ts";
import { createOpenAiCompatibleProvider, type JsonMode } from "./openai-compatible.ts";
import { createOpenRouterProvider } from "./openrouter.ts";
import { createLlmRouter, parseModelChain, type LlmPrices, type LlmProvider, type LlmRoutes } from "./router.ts";

/**
 * LLM configuration from plain variables (Worker bindings, process.env…), runtime-agnostic.
 *
 *   LLM_EXTRACTION = "openrouter:deepseek/deepseek-v4.1-flash-1017, openai:gpt-5-mini"
 *   LLM_DRAFTING   = "openrouter:anthropic/claude-sonnet-5.5, groq:llama-3.3-70b-versatile"
 *
 * Each value is an ordered fallback chain of `provider:model`. Providers:
 * - `openrouter`: OPENROUTER_API_KEY (and optional AI_GATEWAY_OPENROUTER_URL)
 * - `openai`: OPENAI_API_KEY (and optional OPENAI_BASE_URL)
 * - `bedrock`: BEDROCK_REGION (or AWS_REGION) and either a Bedrock API key (AWS_BEARER_TOKEN_BEDROCK)
 *   or AWS credentials (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, optional AWS_SESSION_TOKEN).
 *   Optional: BEDROCK_JSON_MODE (tool | prompt), BEDROCK_MAX_TOKENS, BEDROCK_ENDPOINT.
 * - any other name, as an OpenAI-compatible endpoint: LLM_PROVIDER_<NAME>_BASE_URL, plus optional
 *   _API_KEY, _API_KEY_HEADER (e.g. `api-key` for Azure) and _JSON_MODE (json_schema | json_object | none).
 *   <NAME> is the provider name in uppercase with «-» as «_» (e.g. `my-vllm` → LLM_PROVIDER_MY_VLLM_…).
 *
 * LLM_PRICES (optional, JSON) gives USD per million tokens for providers that do not report cost:
 *   {"openai:gpt-5-mini": {"input": 0.25, "output": 2}}
 *
 * The legacy OPENROUTER_*_MODEL / OPENROUTER_*_FALLBACK variables are still read when the LLM_*
 * ones are not set.
 */
export interface LlmVars {
  LLM_EXTRACTION?: string;
  LLM_DRAFTING?: string;
  LLM_PRICES?: string;
  OPENROUTER_API_KEY?: string;
  AI_GATEWAY_OPENROUTER_URL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_BASE_URL?: string;
  BEDROCK_REGION?: string;
  AWS_REGION?: string;
  AWS_BEARER_TOKEN_BEDROCK?: string;
  AWS_ACCESS_KEY_ID?: string;
  AWS_SECRET_ACCESS_KEY?: string;
  AWS_SESSION_TOKEN?: string;
  BEDROCK_JSON_MODE?: string;
  BEDROCK_MAX_TOKENS?: string;
  BEDROCK_ENDPOINT?: string;
  /** @deprecated use LLM_EXTRACTION */
  OPENROUTER_EXTRACTION_MODEL?: string;
  /** @deprecated use LLM_EXTRACTION */
  OPENROUTER_EXTRACTION_FALLBACK?: string;
  /** @deprecated use LLM_DRAFTING */
  OPENROUTER_DRAFTING_MODEL?: string;
  /** @deprecated use LLM_DRAFTING */
  OPENROUTER_DRAFTING_FALLBACK?: string;
}

export const DEFAULT_LLM_ROUTES = {
  extraction: "openrouter:deepseek/deepseek-v4.1-flash-1017, openrouter:openai/gpt-5-mini",
  drafting: "openrouter:anthropic/claude-sonnet-5.5, openrouter:google/gemini-3-flash-preview",
} as const;

const BUILT_IN = new Set(["openrouter", "openai", "bedrock"]);
const JSON_MODES = new Set<JsonMode>(["json_schema", "json_object", "none"]);

function legacyChain(primary?: string, fallback?: string): string | undefined {
  const models = [primary, fallback].filter((m): m is string => Boolean(m && m.trim()));
  return models.length ? models.map((m) => `openrouter:${m.trim()}`).join(", ") : undefined;
}

export function llmRoutesFromVars(vars: LlmVars): LlmRoutes {
  const extraction =
    vars.LLM_EXTRACTION ||
    legacyChain(vars.OPENROUTER_EXTRACTION_MODEL, vars.OPENROUTER_EXTRACTION_FALLBACK) ||
    DEFAULT_LLM_ROUTES.extraction;
  const drafting =
    vars.LLM_DRAFTING ||
    legacyChain(vars.OPENROUTER_DRAFTING_MODEL, vars.OPENROUTER_DRAFTING_FALLBACK) ||
    DEFAULT_LLM_ROUTES.drafting;
  return { extraction: parseModelChain(extraction), drafting: parseModelChain(drafting) };
}

/** Parses LLM_PRICES; an invalid value is reported and ignored (costs stay unknown). */
export function llmPricesFromVars(vars: LlmVars): LlmPrices {
  if (!vars.LLM_PRICES) return {};
  try {
    const parsed = JSON.parse(vars.LLM_PRICES) as Record<string, { input?: unknown; output?: unknown }>;
    const prices: LlmPrices = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value?.input === "number" && typeof value?.output === "number") {
        prices[key] = { input: value.input, output: value.output };
      }
    }
    return prices;
  } catch {
    console.error(JSON.stringify({ event: "llm_prices_invalid", message: "LLM_PRICES no es JSON válido; se ignora" }));
    return {};
  }
}

/** OpenAI-compatible providers named in the routes and configured through LLM_PROVIDER_<NAME>_*. */
function customProviders(vars: LlmVars, routes: LlmRoutes): LlmProvider[] {
  const all = vars as unknown as Record<string, unknown>;
  const read = (key: string) => (typeof all[key] === "string" && (all[key] as string).trim() ? (all[key] as string).trim() : undefined);
  const names = new Set(Object.values(routes).flat().map((r) => r.provider));
  const providers: LlmProvider[] = [];
  for (const name of names) {
    if (BUILT_IN.has(name)) continue;
    const prefix = `LLM_PROVIDER_${name.toUpperCase().replace(/-/g, "_")}_`;
    const apiKey = read(`${prefix}API_KEY`);
    const keyHeader = read(`${prefix}API_KEY_HEADER`);
    const mode = read(`${prefix}JSON_MODE`) as JsonMode | undefined;
    providers.push(
      createOpenAiCompatibleProvider({
        name,
        baseUrl: read(`${prefix}BASE_URL`),
        // With a custom header the key travels there instead of «Authorization: Bearer»
        apiKey: keyHeader ? undefined : apiKey,
        headers: keyHeader && apiKey ? { [keyHeader]: apiKey } : undefined,
        requiresApiKey: Boolean(apiKey) && !keyHeader,
        jsonMode: mode && JSON_MODES.has(mode) ? mode : undefined,
      })
    );
  }
  return providers;
}

/** Builds the client with every provider the configuration mentions; the routes decide the order. */
export function createLlmClientFromVars(
  vars: LlmVars,
  options: { onCall?: (call: LlmCallRecord) => Promise<void> | void } = {}
): LlmClient {
  const routes = llmRoutesFromVars(vars);
  return createLlmRouter(
    routes,
    [
      createOpenRouterProvider({ apiKey: vars.OPENROUTER_API_KEY, endpoint: vars.AI_GATEWAY_OPENROUTER_URL }),
      createOpenAiCompatibleProvider({
        name: "openai",
        baseUrl: vars.OPENAI_BASE_URL || "https://api.openai.com/v1",
        apiKey: vars.OPENAI_API_KEY,
      }),
      createBedrockProvider({
        region: vars.BEDROCK_REGION || vars.AWS_REGION,
        apiKey: vars.AWS_BEARER_TOKEN_BEDROCK,
        credentials: {
          accessKeyId: vars.AWS_ACCESS_KEY_ID,
          secretAccessKey: vars.AWS_SECRET_ACCESS_KEY,
          sessionToken: vars.AWS_SESSION_TOKEN || undefined,
        },
        endpoint: vars.BEDROCK_ENDPOINT,
        jsonMode: vars.BEDROCK_JSON_MODE === "prompt" ? ("prompt" as BedrockJsonMode) : undefined,
        maxTokens: Number(vars.BEDROCK_MAX_TOKENS) > 0 ? Number(vars.BEDROCK_MAX_TOKENS) : undefined,
      }),
      ...customProviders(vars, routes),
    ],
    { prices: llmPricesFromVars(vars), onCall: options.onCall }
  );
}

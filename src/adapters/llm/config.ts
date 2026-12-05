import type { LlmClient } from "../../ports/llm.ts";
import { createOpenRouterProvider } from "./openrouter.ts";
import { createLlmRouter, parseModelChain, type LlmRoutes } from "./router.ts";

/**
 * LLM configuration from plain variables (Worker bindings, process.env…), runtime-agnostic.
 *
 *   LLM_EXTRACTION = "openrouter:google/gemini-2.5-flash, openrouter:openai/gpt-5-mini"
 *   LLM_DRAFTING   = "openrouter:anthropic/claude-sonnet-5.5, openrouter:google/gemini-3-flash-preview"
 *
 * Each value is an ordered fallback chain of `provider:model`. The legacy OPENROUTER_*_MODEL /
 * OPENROUTER_*_FALLBACK variables are still read when the LLM_* ones are not set.
 */
export interface LlmVars {
  LLM_EXTRACTION?: string;
  LLM_DRAFTING?: string;
  OPENROUTER_API_KEY?: string;
  AI_GATEWAY_OPENROUTER_URL?: string;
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
  extraction: "openrouter:google/gemini-2.5-flash, openrouter:openai/gpt-5-mini",
  drafting: "openrouter:anthropic/claude-sonnet-5.5, openrouter:google/gemini-3-flash-preview",
} as const;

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

/** Builds the client with every provider adapter available; the routes decide which are used. */
export function createLlmClientFromVars(vars: LlmVars): LlmClient {
  return createLlmRouter(llmRoutesFromVars(vars), [
    createOpenRouterProvider({ apiKey: vars.OPENROUTER_API_KEY, endpoint: vars.AI_GATEWAY_OPENROUTER_URL }),
  ]);
}

import type { Embeddings } from "../../ports/vectors.ts";
import { isUsableApiKey } from "./openrouter.ts";
import { parseModelChain } from "./router.ts";

const BATCH = 64;
const MAX_CHARS = 2000;

export interface ApiEmbeddingsOptions {
  /** Provider name, for error messages */
  name: string;
  /** Base URL up to /v1 */
  baseUrl: string;
  model: string;
  apiKey?: string;
  /** Extra headers (e.g. `api-key` for Azure) */
  headers?: Record<string, string>;
  /** Requested size (text-embedding-3-* accept it); otherwise the model's own */
  dimensions?: number;
}

/** Embeddings from any OpenAI-compatible `/embeddings` endpoint (OpenAI, Azure, Ollama, vLLM…). */
export function apiEmbeddings(options: ApiEmbeddingsOptions): Embeddings {
  const endpoint = `${options.baseUrl.replace(/\/+$/, "")}/embeddings`;
  return {
    model: `${options.name}:${options.model}`,
    async embed(texts) {
      if (texts.length === 0) return [];
      const vectors: number[][] = [];
      for (let i = 0; i < texts.length; i += BATCH) {
        const input = texts.slice(i, i + BATCH).map((t) => t.trim().slice(0, MAX_CHARS) || "-");
        const response = await fetch(endpoint, {
          method: "POST",
          signal: AbortSignal.timeout(60_000),
          headers: {
            "Content-Type": "application/json",
            ...(options.apiKey ? { Authorization: `Bearer ${options.apiKey}` } : {}),
            ...options.headers,
          },
          body: JSON.stringify({
            model: options.model,
            input,
            ...(options.dimensions ? { dimensions: options.dimensions } : {}),
          }),
        });
        if (!response.ok) {
          const errText = await response.text().catch(() => "");
          throw new Error(`${options.name} embeddings HTTP ${response.status}: ${errText.slice(0, 200)}`);
        }
        const payload = (await response.json()) as { data?: Array<{ index?: number; embedding?: number[] }> };
        const data = [...(payload.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        if (data.length !== input.length || data.some((d) => !Array.isArray(d.embedding))) return null;
        vectors.push(...data.map((d) => d.embedding!));
      }
      return vectors;
    },
  };
}

/**
 * Embeddings from plain variables, for runtimes without Workers AI:
 *
 *   EMBEDDINGS = "openai:text-embedding-3-small"     (provider:model)
 *   EMBEDDINGS_DIMENSIONS = "1024"                   (optional)
 *
 * Credentials are the provider's own: OPENAI_API_KEY / OPENAI_BASE_URL for `openai`, or
 * LLM_PROVIDER_<NAME>_BASE_URL / _API_KEY / _API_KEY_HEADER for any other name. Returns undefined
 * when not configured (clustering then relies on recency only).
 */
export interface EmbeddingsVars {
  EMBEDDINGS?: string;
  EMBEDDINGS_DIMENSIONS?: string;
  OPENAI_API_KEY?: string;
  OPENAI_BASE_URL?: string;
}

export function createEmbeddingsFromVars(vars: EmbeddingsVars): Embeddings | undefined {
  const [ref] = parseModelChain(vars.EMBEDDINGS, "openai");
  if (!ref) return undefined;
  const dimensions = Number(vars.EMBEDDINGS_DIMENSIONS) > 0 ? Number(vars.EMBEDDINGS_DIMENSIONS) : undefined;

  if (ref.provider === "openai") {
    if (!isUsableApiKey(vars.OPENAI_API_KEY)) return undefined;
    return apiEmbeddings({
      name: "openai",
      baseUrl: vars.OPENAI_BASE_URL || "https://api.openai.com/v1",
      apiKey: vars.OPENAI_API_KEY,
      model: ref.model,
      dimensions,
    });
  }

  const all = vars as unknown as Record<string, unknown>;
  const read = (key: string) => (typeof all[key] === "string" && (all[key] as string).trim() ? (all[key] as string).trim() : undefined);
  const prefix = `LLM_PROVIDER_${ref.provider.toUpperCase().replace(/-/g, "_")}_`;
  const baseUrl = read(`${prefix}BASE_URL`);
  if (!baseUrl) return undefined;
  const apiKey = read(`${prefix}API_KEY`);
  const keyHeader = read(`${prefix}API_KEY_HEADER`);
  return apiEmbeddings({
    name: ref.provider,
    baseUrl,
    model: ref.model,
    apiKey: keyHeader ? undefined : apiKey,
    headers: keyHeader && apiKey ? { [keyHeader]: apiKey } : undefined,
    dimensions,
  });
}

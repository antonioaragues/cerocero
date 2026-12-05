import { parseModelJson } from "./json.ts";
import type { LlmProvider } from "./router.ts";

const DEFAULT_OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

export interface OpenRouterOptions {
  apiKey?: string;
  /** Optional proxy in front of OpenRouter (e.g. Cloudflare AI Gateway) */
  endpoint?: string;
}

export function isUsableApiKey(key: string | undefined): key is string {
  return Boolean(key && key.trim().length > 10 && !key.includes("replace-me"));
}

/**
 * OpenRouter provider: strict JSON Schema output (`require_parameters: true`), OpenRouter's
 * native fallback across the models of the group and the real cost of each call (usage
 * accounting). The response is validated with Zod.
 */
export function createOpenRouterProvider(options: OpenRouterOptions): LlmProvider {
  return {
    name: "openrouter",

    isConfigured() {
      return isUsableApiKey(options.apiKey);
    },

    async generateJson(request, models) {
      if (!isUsableApiKey(options.apiKey)) {
        throw new Error("OPENROUTER_API_KEY no está configurada");
      }
      const [primaryModel] = models;
      if (!primaryModel) throw new Error("OpenRouter: no hay modelos configurados");

      const response = await fetch(options.endpoint || DEFAULT_OPENROUTER_URL, {
        method: "POST",
        // A hung connection must fail fast so the step can retry instead of timing out
        signal: AbortSignal.timeout(request.timeoutMs ?? (request.task === "drafting" ? 120_000 : 90_000)),
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://cerocero.org",
          "X-Title": "cerocero",
        },
        body: JSON.stringify({
          model: primaryModel,
          models,
          temperature: request.temperature ?? (request.task === "extraction" ? 0 : 0.2),
          provider: {
            require_parameters: true,
          },
          // Usage accounting: the response carries the real cost of the call
          usage: { include: true },
          response_format: {
            type: "json_schema",
            json_schema: {
              name: request.schemaName,
              strict: true,
              schema: request.jsonSchema,
            },
          },
          messages: [
            { role: "system", content: request.systemPrompt },
            { role: "user", content: request.userPrompt },
          ],
        }),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        throw new Error(`OpenRouter HTTP ${response.status}: ${errText.slice(0, 300)}`);
      }

      const payload = (await response.json()) as {
        model?: string;
        usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
        choices?: Array<{ message?: { content?: string } }>;
      };

      const rawContent = payload.choices?.[0]?.message?.content;
      if (!rawContent) {
        throw new Error("OpenRouter devolvió una respuesta sin contenido");
      }

      return {
        data: request.zodSchema.parse(parseModelJson(rawContent)),
        provider: "openrouter",
        modelUsed: payload.model ?? primaryModel,
        usage: payload.usage
          ? { promptTokens: payload.usage.prompt_tokens, completionTokens: payload.usage.completion_tokens }
          : undefined,
        costUsd: typeof payload.usage?.cost === "number" ? payload.usage.cost : undefined,
      };
    },
  };
}

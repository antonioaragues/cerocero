import { parseModelJson } from "./json.ts";
import type { LlmProvider } from "./router.ts";

const DEFAULT_OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

export interface OpenRouterOptions {
  apiKey?: string;
  /** Optional proxy in front of OpenRouter (e.g. Cloudflare AI Gateway) */
  endpoint?: string;
}

/** OpenRouter (and OpenAI-style APIs) when an endpoint does not accept a parameter we sent. */
export function rejectsParameters(status: number, body: string): boolean {
  return (
    (status === 404 && /requested parameters/i.test(body)) ||
    (status === 400 && /temperature/i.test(body) && /(unsupported|not support|does not support|only the default)/i.test(body))
  );
}

export function isUsableApiKey(key: string | undefined): key is string {
  return Boolean(key && key.trim().length > 10 && !key.includes("replace-me"));
}

/**
 * OpenRouter provider: strict JSON Schema output (`require_parameters: true`) and the real cost of
 * each call (usage accounting). The models of the group are tried one at a time, in order: in a
 * single multi-model request OpenRouter silently skips a model that rejects a parameter (e.g.
 * temperature on reasoning models) and answers with the next one. OpenRouter still balances each
 * model across its providers. The response is validated with Zod.
 */
export function createOpenRouterProvider(options: OpenRouterOptions): LlmProvider {
  async function callModel(
    request: Parameters<LlmProvider["generateJson"]>[0],
    model: string
  ): Promise<{ payload: OpenRouterPayload }> {
    const send = (withTemperature: boolean) =>
      fetch(options.endpoint || DEFAULT_OPENROUTER_URL, {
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
          model,
          ...(withTemperature ? { temperature: request.temperature ?? (request.task === "extraction" ? 0 : 0.2) } : {}),
          // Only endpoints that support every parameter (above all, strict JSON Schema output)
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

    let response = await send(true);
    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      // Reasoning models (GPT-5, recent Claude…) do not accept temperature; with
      // require_parameters OpenRouter then finds no endpoint. Retry once without it.
      if (rejectsParameters(response.status, errText)) {
        response = await send(false);
      }
      if (!response.ok) {
        const retryText = response.bodyUsed ? errText : await response.text().catch(() => "");
        throw new Error(`OpenRouter HTTP ${response.status} (${model}): ${retryText.slice(0, 300)}`);
      }
    }
    return { payload: (await response.json()) as OpenRouterPayload };
  }

  return {
    name: "openrouter",

    isConfigured() {
      return isUsableApiKey(options.apiKey);
    },

    async generateJson(request, models) {
      if (!isUsableApiKey(options.apiKey)) {
        throw new Error("OPENROUTER_API_KEY no está configurada");
      }
      if (models.length === 0) throw new Error("OpenRouter: no hay modelos configurados");

      let lastError: unknown;
      for (const model of models) {
        try {
          const { payload } = await callModel(request, model);
          const rawContent = payload.choices?.[0]?.message?.content;
          if (!rawContent) throw new Error(`OpenRouter devolvió una respuesta sin contenido (${model})`);
          return {
            data: request.zodSchema.parse(parseModelJson(rawContent)),
            provider: "openrouter",
            modelUsed: payload.model ?? model,
            usage: payload.usage
              ? { promptTokens: payload.usage.prompt_tokens, completionTokens: payload.usage.completion_tokens }
              : undefined,
            costUsd: typeof payload.usage?.cost === "number" ? payload.usage.cost : undefined,
          };
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    },
  };
}

interface OpenRouterPayload {
  model?: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
  choices?: Array<{ message?: { content?: string } }>;
}

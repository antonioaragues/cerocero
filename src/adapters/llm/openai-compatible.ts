import { parseModelJson, schemaInstruction } from "./json.ts";
import { isUsableApiKey, rejectsParameters } from "./openrouter.ts";
import type { LlmProvider } from "./router.ts";

/**
 * How the provider is asked for JSON:
 * - `json_schema`: strict structured output (OpenAI, Azure, most modern servers)
 * - `json_object`: JSON mode, with the schema in the system prompt (older or simpler servers)
 * - `none`: only the instruction in the prompt (servers without JSON mode)
 * The answer is always validated with Zod on our side.
 */
export type JsonMode = "json_schema" | "json_object" | "none";

export interface OpenAiCompatibleOptions {
  /** Name used in routes, e.g. `openai`, `groq`, `ollama` */
  name: string;
  /** Base URL up to /v1, e.g. https://api.openai.com/v1 */
  baseUrl?: string;
  /** Optional for local servers without authentication */
  apiKey?: string;
  /** Local servers (Ollama, vLLM) usually need no key */
  requiresApiKey?: boolean;
  jsonMode?: JsonMode;
  /** Extra headers, e.g. `api-key` for Azure */
  headers?: Record<string, string>;
}

/**
 * Any OpenAI-compatible Chat Completions endpoint. There is no native multi-model fallback in this
 * API, so the models of the group are tried in order here.
 */
export function createOpenAiCompatibleProvider(options: OpenAiCompatibleOptions): LlmProvider {
  const requiresKey = options.requiresApiKey ?? true;
  const jsonMode = options.jsonMode ?? "json_schema";
  const endpoint = options.baseUrl ? `${options.baseUrl.replace(/\/+$/, "")}/chat/completions` : "";

  return {
    name: options.name,

    isConfigured() {
      return Boolean(endpoint) && (!requiresKey || isUsableApiKey(options.apiKey));
    },

    async generateJson(request, models) {
      if (!endpoint) throw new Error(`${options.name}: falta la URL base del proveedor`);
      let lastError: unknown;
      for (const model of models) {
        try {
          const system =
            jsonMode === "json_schema"
              ? request.systemPrompt
              : request.systemPrompt + schemaInstruction(request.schemaName, request.jsonSchema);
          const send = (withTemperature: boolean) =>
            fetch(endpoint, {
              method: "POST",
              signal: AbortSignal.timeout(request.timeoutMs ?? (request.task === "drafting" ? 120_000 : 90_000)),
              headers: {
                "Content-Type": "application/json",
                ...(options.apiKey ? { Authorization: `Bearer ${options.apiKey}` } : {}),
                ...options.headers,
              },
              body: JSON.stringify({
                model,
                ...(withTemperature ? { temperature: request.temperature ?? (request.task === "extraction" ? 0 : 0.2) } : {}),
                ...(jsonMode === "json_schema"
                  ? {
                      response_format: {
                        type: "json_schema",
                        json_schema: { name: request.schemaName, strict: true, schema: request.jsonSchema },
                      },
                    }
                  : jsonMode === "json_object"
                    ? { response_format: { type: "json_object" } }
                    : {}),
                messages: [
                  { role: "system", content: system },
                  { role: "user", content: request.userPrompt },
                ],
              }),
            });

          let response = await send(true);
          if (!response.ok) {
            const errText = await response.text().catch(() => "");
            // Reasoning models reject temperature: retry once without it
            if (rejectsParameters(response.status, errText)) response = await send(false);
            if (!response.ok) {
              const retryText = response.bodyUsed ? errText : await response.text().catch(() => "");
              throw new Error(`${options.name} HTTP ${response.status}: ${retryText.slice(0, 300)}`);
            }
          }

          const payload = (await response.json()) as {
            model?: string;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
            choices?: Array<{ message?: { content?: string } }>;
          };
          const content = payload.choices?.[0]?.message?.content;
          if (!content) throw new Error(`${options.name} devolvió una respuesta sin contenido`);

          return {
            data: request.zodSchema.parse(parseModelJson(content)),
            provider: options.name,
            // Some servers echo a dated or aliased id; prices are configured with the requested one
            modelUsed: model,
            usage: payload.usage
              ? { promptTokens: payload.usage.prompt_tokens, completionTokens: payload.usage.completion_tokens }
              : undefined,
          };
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    },
  };
}

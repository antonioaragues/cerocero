import { z } from "zod";
import type { Env } from "../types.ts";

export interface OpenRouterJsonCallOptions<T extends z.ZodTypeAny> {
  env: Env;
  task: "extraction" | "drafting";
  systemPrompt: string;
  userPrompt: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  zodSchema: T;
  temperature?: number;
  timeoutMs?: number;
}

const DEFAULT_OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

export function isOpenRouterConfigured(env: Env): boolean {
  return Boolean(
    env.OPENROUTER_API_KEY &&
      env.OPENROUTER_API_KEY.trim().length > 10 &&
      !env.OPENROUTER_API_KEY.includes("replace-me")
  );
}

/**
 * Calls OpenRouter (or Cloudflare AI Gateway -> OpenRouter when AI_GATEWAY_OPENROUTER_URL is set)
 * with strict JSON Schema enforcement (`require_parameters: true`), native model fallbacks,
 * and Zod runtime validation.
 */
export async function callOpenRouterJson<T extends z.ZodTypeAny>(
  options: OpenRouterJsonCallOptions<T>
): Promise<{ data: z.infer<T>; modelUsed: string; usage?: { prompt_tokens?: number; completion_tokens?: number } }> {
  const { env, task, systemPrompt, userPrompt, schemaName, jsonSchema, zodSchema } = options;

  if (!isOpenRouterConfigured(env)) {
    throw new Error("OPENROUTER_API_KEY no está configurada en los secretos del Worker");
  }

  const primaryModel =
    task === "drafting"
      ? env.OPENROUTER_DRAFTING_MODEL || "anthropic/claude-sonnet-5.5"
      : env.OPENROUTER_EXTRACTION_MODEL || "google/gemini-2.5-flash";

  const fallbackModel =
    task === "drafting"
      ? env.OPENROUTER_DRAFTING_FALLBACK || "google/gemini-3-flash-preview"
      : env.OPENROUTER_EXTRACTION_FALLBACK || "openai/gpt-5-mini";

  const endpoint = env.AI_GATEWAY_OPENROUTER_URL || DEFAULT_OPENROUTER_URL;
  const models = primaryModel === fallbackModel ? [primaryModel] : [primaryModel, fallbackModel];

  const response = await fetch(endpoint, {
    method: "POST",
    // A hung connection must fail fast so the Workflow step can retry instead of timing out
    signal: AbortSignal.timeout(options.timeoutMs ?? (task === "drafting" ? 120_000 : 90_000)),
    headers: {
      Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://portada.local",
      "X-Title": "Portada de noticias",
    },
    body: JSON.stringify({
      model: primaryModel,
      models,
      temperature: options.temperature ?? (task === "extraction" ? 0 : 0.2),
      provider: {
        require_parameters: true,
      },
      response_format: {
        type: "json_schema",
        json_schema: {
          name: schemaName,
          strict: true,
          schema: jsonSchema,
        },
      },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`OpenRouter HTTP ${response.status}: ${errText.slice(0, 300)}`);
  }

  const payload = (await response.json()) as {
    model?: string;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    choices?: Array<{ message?: { content?: string } }>;
  };

  const rawContent = payload.choices?.[0]?.message?.content;
  if (!rawContent) {
    throw new Error("OpenRouter devolvió una respuesta sin contenido");
  }

  const parsedJson: unknown = JSON.parse(rawContent);
  const validated = zodSchema.parse(parsedJson);

  return {
    data: validated,
    modelUsed: payload.model ?? primaryModel,
    usage: payload.usage,
  };
}

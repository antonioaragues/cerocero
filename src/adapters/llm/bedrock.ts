import { parseModelJson, schemaInstruction } from "./json.ts";
import { isUsableApiKey } from "./openrouter.ts";
import type { LlmProvider } from "./router.ts";
import { signRequest, type AwsCredentials } from "./sigv4.ts";

/**
 * How Bedrock is asked for JSON:
 * - `tool`: a forced tool whose input schema is ours (Anthropic, Mistral Large, Amazon Nova…)
 * - `prompt`: the schema in the system prompt and the JSON parsed from the text answer
 */
export type BedrockJsonMode = "tool" | "prompt";

export interface BedrockOptions {
  region?: string;
  /** Bedrock API key (Authorization: Bearer); takes precedence over AWS credentials */
  apiKey?: string;
  credentials?: Partial<AwsCredentials>;
  /** Override of https://bedrock-runtime.<region>.amazonaws.com (VPC endpoints, proxies) */
  endpoint?: string;
  jsonMode?: BedrockJsonMode;
  maxTokens?: number;
}

interface ConverseResponse {
  output?: { message?: { content?: Array<{ text?: string; toolUse?: { name?: string; input?: unknown } }> } };
  usage?: { inputTokens?: number; outputTokens?: number };
  stopReason?: string;
}

/**
 * Amazon Bedrock through the Converse API, which is the same for every model family. Models are
 * ids or inference profiles (e.g. `eu.anthropic.claude-…`). The models of a group are tried in
 * order; the answer is validated with Zod like any other provider.
 */
export function createBedrockProvider(options: BedrockOptions): LlmProvider {
  const jsonMode = options.jsonMode ?? "tool";
  const hasKeys = Boolean(options.credentials?.accessKeyId && options.credentials?.secretAccessKey);
  const base = (options.endpoint || (options.region ? `https://bedrock-runtime.${options.region}.amazonaws.com` : "")).replace(
    /\/+$/,
    ""
  );

  return {
    name: "bedrock",

    isConfigured() {
      return Boolean(base && options.region) && (isUsableApiKey(options.apiKey) || hasKeys);
    },

    async generateJson(request, models) {
      if (!options.region || !base) throw new Error("bedrock: falta la región (BEDROCK_REGION o AWS_REGION)");
      let lastError: unknown;
      for (const model of models) {
        try {
          const toolName = request.schemaName.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64) || "resultado";
          const body = JSON.stringify({
            system: [
              {
                text: jsonMode === "tool" ? request.systemPrompt : request.systemPrompt + schemaInstruction(request.schemaName, request.jsonSchema),
              },
            ],
            messages: [{ role: "user", content: [{ text: request.userPrompt }] }],
            inferenceConfig: {
              temperature: request.temperature ?? (request.task === "extraction" ? 0 : 0.2),
              maxTokens: options.maxTokens ?? 4096,
            },
            ...(jsonMode === "tool"
              ? {
                  toolConfig: {
                    tools: [
                      {
                        toolSpec: {
                          name: toolName,
                          description: "Devuelve el resultado estructurado de la tarea.",
                          inputSchema: { json: request.jsonSchema },
                        },
                      },
                    ],
                    toolChoice: { tool: { name: toolName } },
                  },
                }
              : {}),
          });

          const url = `${base}/model/${encodeURIComponent(model)}/converse`;
          const baseHeaders = { "content-type": "application/json", accept: "application/json" };
          const headers = isUsableApiKey(options.apiKey)
            ? { ...baseHeaders, Authorization: `Bearer ${options.apiKey}` }
            : await signRequest({
                method: "POST",
                url,
                headers: baseHeaders,
                body,
                region: options.region,
                service: "bedrock",
                credentials: options.credentials as AwsCredentials,
              });

          const response = await fetch(url, {
            method: "POST",
            signal: AbortSignal.timeout(request.timeoutMs ?? (request.task === "drafting" ? 120_000 : 90_000)),
            headers,
            body,
          });
          if (!response.ok) {
            const errText = await response.text().catch(() => "");
            throw new Error(`bedrock HTTP ${response.status}: ${errText.slice(0, 300)}`);
          }

          const payload = (await response.json()) as ConverseResponse;
          const content = payload.output?.message?.content ?? [];
          const toolInput = content.find((c) => c.toolUse)?.toolUse?.input;
          const text = content.map((c) => c.text ?? "").join("");
          if (toolInput === undefined && !text.trim()) {
            throw new Error(`bedrock devolvió una respuesta sin contenido (stopReason: ${payload.stopReason ?? "?"})`);
          }

          return {
            data: request.zodSchema.parse(toolInput !== undefined ? toolInput : parseModelJson(text)),
            provider: "bedrock",
            modelUsed: model,
            usage: payload.usage
              ? { promptTokens: payload.usage.inputTokens, completionTokens: payload.usage.outputTokens }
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

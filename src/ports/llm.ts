import type { z } from "zod";

/**
 * Port: language models. The core asks for validated JSON for a task; which provider and model
 * answer (OpenRouter, Bedrock, a direct API…) is configuration, resolved by an adapter.
 */
export type LlmTask = "extraction" | "drafting";

export interface LlmJsonRequest<T extends z.ZodTypeAny> {
  task: LlmTask;
  systemPrompt: string;
  userPrompt: string;
  schemaName: string;
  /** JSON Schema sent to providers that enforce structured output */
  jsonSchema: Record<string, unknown>;
  /** Runtime validation, always applied on our side whatever the provider */
  zodSchema: T;
  temperature?: number;
  timeoutMs?: number;
}

export interface LlmUsage {
  promptTokens?: number;
  completionTokens?: number;
}

export interface LlmJsonResult<T> {
  data: T;
  provider: string;
  modelUsed: string;
  usage?: LlmUsage;
}

export interface LlmClient {
  /** True when every task has at least one usable provider */
  isConfigured(): boolean;
  generateJson<T extends z.ZodTypeAny>(request: LlmJsonRequest<T>): Promise<LlmJsonResult<z.infer<T>>>;
}

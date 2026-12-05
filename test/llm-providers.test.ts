import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createOpenAiCompatibleProvider } from "../src/adapters/llm/openai-compatible.ts";
import { createOpenRouterProvider } from "../src/adapters/llm/openrouter.ts";
import { createLlmClientFromVars, llmPricesFromVars } from "../src/adapters/llm/config.ts";
import { parseModelJson } from "../src/adapters/llm/json.ts";

const request = {
  task: "extraction" as const,
  systemPrompt: "Eres un extractor.",
  userPrompt: "Texto",
  schemaName: "claims",
  jsonSchema: { type: "object", properties: { ok: { type: "boolean" } } },
  zodSchema: z.object({ ok: z.boolean() }),
};

const KEY = "sk-test-0123456789";

/** Stubs fetch with one response per call; returns the recorded requests. */
function stubFetch(...responses: Array<{ status?: number; body: unknown }>) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
  const queue = [...responses];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      const next = queue.shift() ?? { status: 500, body: { error: "sin respuesta preparada" } };
      return new Response(JSON.stringify(next.body), { status: next.status ?? 200 });
    })
  );
  return calls;
}

const completion = (content: string, usage = { prompt_tokens: 100, completion_tokens: 20 }) => ({
  body: { model: "eco-del-servidor", choices: [{ message: { content } }], usage },
});

afterEach(() => vi.unstubAllGlobals());

describe("OpenAI-compatible provider", () => {
  it("asks for strict JSON Schema output and returns validated data with tokens", async () => {
    const calls = stubFetch(completion('{"ok": true}'));
    const p = createOpenAiCompatibleProvider({ name: "openai", baseUrl: "https://api.openai.com/v1/", apiKey: KEY });
    const result = await p.generateJson(request, ["gpt-5-mini"]);
    expect(result).toEqual({
      data: { ok: true },
      provider: "openai",
      modelUsed: "gpt-5-mini",
      usage: { promptTokens: 100, completionTokens: 20 },
    });
    expect(calls[0]?.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(calls[0]?.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(calls[0]?.body.response_format).toMatchObject({ type: "json_schema", json_schema: { name: "claims", strict: true } });
  });

  it("tries the next model of the group when one fails", async () => {
    const calls = stubFetch({ status: 503, body: { error: "saturado" } }, completion('{"ok": false}'));
    const p = createOpenAiCompatibleProvider({ name: "groq", baseUrl: "https://api.groq.com/openai/v1", apiKey: KEY });
    const result = await p.generateJson(request, ["modelo-a", "modelo-b"]);
    expect(calls.map((c) => c.body.model)).toEqual(["modelo-a", "modelo-b"]);
    expect(result.modelUsed).toBe("modelo-b");
  });

  it("in json_object mode puts the schema in the system prompt and accepts fenced JSON", async () => {
    const calls = stubFetch(completion('Aquí tienes:\n```json\n{"ok": true}\n```'));
    const p = createOpenAiCompatibleProvider({ name: "ollama", baseUrl: "http://localhost:11434/v1", requiresApiKey: false, jsonMode: "json_object" });
    expect(p.isConfigured()).toBe(true);
    expect((await p.generateJson(request, ["llama3.3"])).data).toEqual({ ok: true });
    expect(calls[0]?.body.response_format).toEqual({ type: "json_object" });
    const system = (calls[0]?.body.messages as Array<{ content: string }>)[0]?.content;
    expect(system).toContain("JSON Schema");
    expect(calls[0]?.headers.Authorization).toBeUndefined();
  });

  it("rejects answers that do not match the schema", async () => {
    stubFetch(completion('{"ok": "sí"}'));
    const p = createOpenAiCompatibleProvider({ name: "openai", baseUrl: "https://x/v1", apiKey: KEY });
    await expect(p.generateJson(request, ["m"])).rejects.toThrow();
  });

  it("is not configured without base URL or with a placeholder key", () => {
    expect(createOpenAiCompatibleProvider({ name: "x", apiKey: KEY }).isConfigured()).toBe(false);
    expect(createOpenAiCompatibleProvider({ name: "x", baseUrl: "https://x/v1", apiKey: "replace-me" }).isConfigured()).toBe(false);
  });
});

describe("OpenRouter provider", () => {
  it("asks for usage accounting and returns the reported cost", async () => {
    const calls = stubFetch(completion('{"ok": true}', { prompt_tokens: 10, completion_tokens: 5, cost: 0.00031 } as never));
    const result = await createOpenRouterProvider({ apiKey: KEY }).generateJson(request, ["a/b", "c/d"]);
    expect(calls[0]?.body).toMatchObject({ model: "a/b", usage: { include: true }, provider: { require_parameters: true } });
    expect(calls[0]?.body).not.toHaveProperty("models");
    expect(result.costUsd).toBe(0.00031);
  });

  it("tries the models of the chain one at a time, in order", async () => {
    // A single multi-model request would let OpenRouter silently skip the first model
    const calls = stubFetch({ status: 503, body: { error: { message: "overloaded" } } }, completion('{"ok": true}'));
    const result = await createOpenRouterProvider({ apiKey: KEY }).generateJson(request, ["anthropic/claude-sonnet-5.5", "google/gemini-3-flash-preview"]);
    expect(calls.map((c) => c.body.model)).toEqual(["anthropic/claude-sonnet-5.5", "google/gemini-3-flash-preview"]);
    expect(result.modelUsed).toBe("eco-del-servidor");
  });
});

describe("configuration from variables", () => {
  it("builds an OpenAI-compatible provider for any name with LLM_PROVIDER_<NAME>_BASE_URL", async () => {
    const calls = stubFetch(completion('{"ok": true}'));
    const client = createLlmClientFromVars({
      LLM_EXTRACTION: "azure-eu:gpt-5-mini",
      LLM_DRAFTING: "azure-eu:gpt-5",
      LLM_PROVIDER_AZURE_EU_BASE_URL: "https://mi-recurso.openai.azure.com/openai/v1",
      LLM_PROVIDER_AZURE_EU_API_KEY: KEY,
      LLM_PROVIDER_AZURE_EU_API_KEY_HEADER: "api-key",
    } as never);
    expect(client.isConfigured()).toBe(true);
    const result = await client.generateJson(request);
    expect(result.provider).toBe("azure-eu");
    expect(calls[0]?.headers["api-key"]).toBe(KEY);
    expect(calls[0]?.headers.Authorization).toBeUndefined();
  });

  it("is not configured when a task's only provider has no credentials", () => {
    expect(createLlmClientFromVars({ LLM_EXTRACTION: "openai:gpt-5-mini", LLM_DRAFTING: "openai:gpt-5" }).isConfigured()).toBe(false);
  });

  it("reads LLM_PRICES and ignores invalid entries", () => {
    expect(llmPricesFromVars({ LLM_PRICES: '{"openai:gpt-5-mini": {"input": 0.25, "output": 2}, "x:y": {"input": "caro"}}' })).toEqual({
      "openai:gpt-5-mini": { input: 0.25, output: 2 },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(llmPricesFromVars({ LLM_PRICES: "no es json" })).toEqual({});
  });
});

describe("parseModelJson", () => {
  it("accepts plain, fenced and surrounded JSON", () => {
    expect(parseModelJson('{"a":1}')).toEqual({ a: 1 });
    expect(parseModelJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseModelJson('Claro: {"a":1}. ¿Algo más?')).toEqual({ a: 1 });
    expect(() => parseModelJson("sin json")).toThrow(/no es JSON/);
  });
});

describe("models that reject temperature", () => {
  it("OpenRouter: retries without temperature when no endpoint accepts the parameters", async () => {
    const calls = stubFetch(
      { status: 404, body: { error: { message: "No endpoints found that can handle the requested parameters." } } },
      completion('{"ok": true}', { prompt_tokens: 1, completion_tokens: 1, cost: 0.0001 } as never)
    );
    const result = await createOpenRouterProvider({ apiKey: KEY }).generateJson(request, ["openai/gpt-5-mini"]);
    expect(result.data).toEqual({ ok: true });
    expect(calls[0]?.body).toHaveProperty("temperature", 0);
    expect(calls[1]?.body).not.toHaveProperty("temperature");
    expect(calls[1]?.body).toMatchObject({ provider: { require_parameters: true } });
  });

  it("OpenAI-compatible: retries without temperature on «unsupported value»", async () => {
    const calls = stubFetch(
      { status: 400, body: { error: { message: "Unsupported value: 'temperature' does not support 0 with this model. Only the default (1) value is supported." } } },
      completion('{"ok": true}')
    );
    const p = createOpenAiCompatibleProvider({ name: "openai", baseUrl: "https://api.openai.com/v1", apiKey: KEY });
    expect((await p.generateJson(request, ["gpt-5-mini"])).data).toEqual({ ok: true });
    expect(calls).toHaveLength(2);
    expect(calls[1]?.body).not.toHaveProperty("temperature");
  });

  it("does not retry other errors", async () => {
    const calls = stubFetch({ status: 401, body: { error: { message: "No auth credentials found" } } });
    await expect(createOpenRouterProvider({ apiKey: KEY }).generateJson(request, ["x/y"])).rejects.toThrow(/401/);
    expect(calls).toHaveLength(1);
  });
});

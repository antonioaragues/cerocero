import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createLlmRouter, parseModelChain, type LlmProvider } from "../src/adapters/llm/router.ts";
import { DEFAULT_LLM_ROUTES, llmRoutesFromVars } from "../src/adapters/llm/config.ts";

const request = {
  task: "extraction" as const,
  systemPrompt: "s",
  userPrompt: "u",
  schemaName: "t",
  jsonSchema: {},
  zodSchema: z.object({ ok: z.boolean() }),
};

function provider(name: string, behaviour: { configured?: boolean; fails?: boolean } = {}): LlmProvider & {
  calls: string[][];
} {
  const calls: string[][] = [];
  return {
    name,
    calls,
    isConfigured: () => behaviour.configured ?? true,
    generateJson: vi.fn(async (_req, models: string[]) => {
      calls.push(models);
      if (behaviour.fails) throw new Error(`${name} caído`);
      return { data: { ok: true }, provider: name, modelUsed: models[0]! };
    }) as LlmProvider["generateJson"],
  };
}

describe("parseModelChain", () => {
  it("reads provider:model entries and keeps colons inside model ids", () => {
    expect(parseModelChain("openrouter:google/gemini-2.5-flash, bedrock:anthropic.claude-haiku:1")).toEqual([
      { provider: "openrouter", model: "google/gemini-2.5-flash" },
      { provider: "bedrock", model: "anthropic.claude-haiku:1" },
    ]);
  });

  it("defaults to OpenRouter for bare model ids, including «:free» suffixes", () => {
    expect(parseModelChain("google/gemma-3:free")).toEqual([{ provider: "openrouter", model: "google/gemma-3:free" }]);
  });
});

describe("llmRoutesFromVars", () => {
  it("prefers LLM_* over the legacy OPENROUTER_* variables", () => {
    const routes = llmRoutesFromVars({ LLM_EXTRACTION: "bedrock:x", OPENROUTER_EXTRACTION_MODEL: "y" });
    expect(routes.extraction).toEqual([{ provider: "bedrock", model: "x" }]);
  });

  it("still reads the legacy variables", () => {
    const routes = llmRoutesFromVars({ OPENROUTER_DRAFTING_MODEL: "a/b", OPENROUTER_DRAFTING_FALLBACK: "c/d" });
    expect(routes.drafting).toEqual([
      { provider: "openrouter", model: "a/b" },
      { provider: "openrouter", model: "c/d" },
    ]);
  });

  it("falls back to the defaults", () => {
    expect(llmRoutesFromVars({}).extraction).toEqual(parseModelChain(DEFAULT_LLM_ROUTES.extraction));
  });
});

describe("createLlmRouter", () => {
  const routes = {
    extraction: parseModelChain("openrouter:m1, openrouter:m2, bedrock:m3"),
    drafting: parseModelChain("openrouter:m4"),
  };

  it("sends consecutive models of one provider in a single call (native fallback)", async () => {
    const or = provider("openrouter");
    const result = await createLlmRouter(routes, [or, provider("bedrock")]).generateJson(request);
    expect(or.calls).toEqual([["m1", "m2"]]);
    expect(result).toMatchObject({ provider: "openrouter", modelUsed: "m1", data: { ok: true } });
  });

  it("falls back to the next provider when one fails", async () => {
    const bedrock = provider("bedrock");
    const result = await createLlmRouter(routes, [provider("openrouter", { fails: true }), bedrock]).generateJson(
      request
    );
    expect(bedrock.calls).toEqual([["m3"]]);
    expect(result.provider).toBe("bedrock");
  });

  it("skips providers without credentials and reports configuration per task", () => {
    const router = createLlmRouter(routes, [provider("openrouter", { configured: false }), provider("bedrock")]);
    // extraction can use bedrock, drafting has no usable provider
    expect(router.isConfigured()).toBe(false);
  });

  it("fails clearly when no provider can serve a task", async () => {
    const router = createLlmRouter(routes, []);
    await expect(router.generateJson(request)).rejects.toThrow(/No hay ningún proveedor/);
  });
});

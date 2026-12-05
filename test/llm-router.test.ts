import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { costFromPrices, createLlmRouter, parseModelChain, type LlmProvider } from "../src/adapters/llm/router.ts";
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

describe("usage and cost tracking", () => {
  const routes = {
    extraction: parseModelChain("openai:gpt-5-mini, openrouter:google/gemini-2.5-flash"),
    drafting: parseModelChain("openrouter:m4"),
  };

  it("reports every attempt, with cost from the price table when the provider does not give it", async () => {
    const calls: unknown[] = [];
    const openai: LlmProvider = {
      name: "openai",
      isConfigured: () => true,
      generateJson: (async () => ({
        data: { ok: true },
        provider: "openai",
        modelUsed: "gpt-5-mini",
        usage: { promptTokens: 1_000_000, completionTokens: 500_000 },
      })) as LlmProvider["generateJson"],
    };
    const router = createLlmRouter(routes, [openai], {
      prices: { "openai:gpt-5-mini": { input: 0.25, output: 2 } },
      onCall: (c) => void calls.push(c),
    });
    const result = await router.generateJson(request);
    expect(result.costUsd).toBeCloseTo(1.25);
    expect(calls).toEqual([
      expect.objectContaining({ task: "extraction", provider: "openai", model: "gpt-5-mini", ok: true, costUsd: 1.25, schemaName: "t" }),
    ]);
  });

  it("prefers the cost reported by the provider and records failed attempts too", async () => {
    const calls: Array<{ ok: boolean; provider: string; costUsd?: number; error?: string }> = [];
    const router = createLlmRouter(
      routes,
      [
        provider("openai", { fails: true }),
        {
          ...provider("openrouter"),
          generateJson: (async () => ({ data: { ok: true }, provider: "openrouter", modelUsed: "x", costUsd: 0.0042 })) as LlmProvider["generateJson"],
        },
      ],
      { prices: { "openrouter:x": { input: 100, output: 100 } }, onCall: (c) => void calls.push(c) }
    );
    const result = await router.generateJson(request);
    expect(result.costUsd).toBe(0.0042);
    expect(calls.map((c) => [c.provider, c.ok])).toEqual([
      ["openai", false],
      ["openrouter", true],
    ]);
    expect(calls[0]?.error).toContain("caído");
  });

  it("a failing recorder never breaks the call", async () => {
    const router = createLlmRouter(routes, [provider("openai")], {
      onCall: () => {
        throw new Error("base de datos caída");
      },
    });
    await expect(router.generateJson(request)).resolves.toMatchObject({ data: { ok: true } });
  });

  it("computes cost from prices only when tokens are known", () => {
    expect(costFromPrices({ "a:b": { input: 1, output: 2 } }, "a", "b", { promptTokens: 2_000_000 })).toBe(2);
    expect(costFromPrices({ "a:b": { input: 1, output: 2 } }, "a", "b")).toBeUndefined();
    expect(costFromPrices({}, "a", "b", { promptTokens: 10 })).toBeUndefined();
  });
});

import { describe, expect, it, vi } from "vitest";
import {
  CANDIDATE_SIMILARITY_THRESHOLD,
  findCandidateEventsForTexts,
  generateEmbeddings,
  upsertEventEmbedding,
} from "../src/llm/embeddings.ts";
import type { Env } from "../src/types.ts";

/**
 * Workers AI + Vectorize are remote-only bindings (not available in local dev), so the semantic
 * clustering path is exercised here against faithful fakes of both bindings.
 */
function fakeEnv(options: {
  matches?: (vector: number[]) => Array<{ id: string; score: number; metadata?: Record<string, unknown> }>;
  aiFails?: boolean;
}) {
  const aiRun = vi.fn(async (_model: string, input: { text: string[] }) => {
    if (options.aiFails) throw new Error("AI unavailable");
    // Deterministic 3-dim "embedding": text length, vowel count, first char code
    return {
      data: input.text.map((t) => [t.length, (t.match(/[aeiou]/gi) ?? []).length, t.charCodeAt(0)]),
    };
  });
  const query = vi.fn(async (vector: number[]) => ({ matches: options.matches?.(vector) ?? [] }));
  const upsert = vi.fn(async () => ({}));
  const env = {
    AI: { run: aiRun },
    VECTOR_INDEX: { query, upsert },
  } as unknown as Env;
  return { env, aiRun, query, upsert };
}

describe("generateEmbeddings", () => {
  it("batches texts in chunks of 50 and preserves order", async () => {
    const { env, aiRun } = fakeEnv({});
    const texts = Array.from({ length: 120 }, (_, i) => `texto ${i}`);
    const vectors = await generateEmbeddings(env, texts);
    expect(aiRun).toHaveBeenCalledTimes(3);
    expect(vectors).toHaveLength(120);
    expect(vectors?.[119]?.[0]).toBe("texto 119".length);
  });

  it("returns null when Workers AI is not bound (local development)", async () => {
    expect(await generateEmbeddings({} as Env, ["a"])).toBeNull();
  });
});

describe("findCandidateEventsForTexts (§3.3 semantic candidates)", () => {
  it("returns the union of close active events above the similarity threshold", async () => {
    const now = Date.now();
    const { env, query } = fakeEnv({
      matches: (vector) =>
        vector[0] === "Debate electoral".length
          ? [
              { id: "debate", score: 0.82, metadata: { updatedAtMs: now } },
              { id: "unrelated", score: CANDIDATE_SIMILARITY_THRESHOLD - 0.05, metadata: { updatedAtMs: now } },
            ]
          : [{ id: "pensiones", score: 0.71, metadata: { updatedAtMs: now } }],
    });
    const ids = await findCandidateEventsForTexts(env, ["Debate electoral", "Subida de las pensiones"]);
    expect(query).toHaveBeenCalledTimes(2);
    expect(ids.sort()).toEqual(["debate", "pensiones"]);
  });

  it("ignores events outside the 3-day window", async () => {
    const old = Date.now() - 4 * 24 * 60 * 60 * 1000;
    const { env } = fakeEnv({ matches: () => [{ id: "old", score: 0.95, metadata: { updatedAtMs: old } }] });
    expect(await findCandidateEventsForTexts(env, ["x"])).toEqual([]);
  });

  it("never throws: a Workers AI outage only means no extra candidates", async () => {
    const { env } = fakeEnv({ aiFails: true });
    await expect(findCandidateEventsForTexts(env, ["x"])).resolves.toEqual([]);
  });

  it("is a no-op without bindings", async () => {
    expect(await findCandidateEventsForTexts({} as Env, ["x"])).toEqual([]);
  });
});

describe("upsertEventEmbedding", () => {
  it("stores section and update time as metadata for the 3-day filter", async () => {
    const { env, upsert } = fakeEnv({});
    await upsertEventEmbedding(env, "event-1", [0.1, 0.2], "nacional", "2026-11-27T10:00:00Z");
    expect(upsert).toHaveBeenCalledWith([
      {
        id: "event-1",
        values: [0.1, 0.2],
        metadata: { section: "nacional", updatedAtMs: Date.parse("2026-11-27T10:00:00Z") },
      },
    ]);
  });
});

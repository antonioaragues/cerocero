import { describe, expect, it, vi } from "vitest";
import {
  CANDIDATE_SIMILARITY_THRESHOLD,
  findCandidateEventsForTexts,
  generateEmbeddings,
  upsertEventEmbedding,
} from "../src/llm/embeddings.ts";
import { vectorizeIndex, workersAiEmbeddings } from "../src/adapters/cloudflare/context.ts";
import type { Embeddings, VectorIndex, VectorMatch } from "../src/ports/vectors.ts";

/** Deterministic 3-dim "embedding": text length, vowel count, first char code. */
const fakeVector = (t: string) => [t.length, (t.match(/[aeiou]/gi) ?? []).length, t.charCodeAt(0)];

function fakePorts(options: { matches?: (vector: number[]) => VectorMatch[]; embeddingsFail?: boolean }) {
  const embed = vi.fn(async (texts: string[]) => {
    if (options.embeddingsFail) throw new Error("AI unavailable");
    return texts.map(fakeVector);
  });
  const query = vi.fn(async (vector: number[]) => options.matches?.(vector) ?? []);
  const upsert = vi.fn(async () => {});
  const embeddings: Embeddings = { model: "fake", embed };
  const vectors: VectorIndex = { query, upsert };
  return { ctx: { embeddings, vectors }, embed, query, upsert };
}

describe("generateEmbeddings", () => {
  it("delegates to the embeddings port", async () => {
    const { ctx, embed } = fakePorts({});
    expect(await generateEmbeddings(ctx, ["hola"])).toEqual([fakeVector("hola")]);
    expect(embed).toHaveBeenCalledOnce();
  });

  it("returns null without an embeddings provider (local development)", async () => {
    expect(await generateEmbeddings({}, ["a"])).toBeNull();
  });
});

describe("findCandidateEventsForTexts (§3.3 semantic candidates)", () => {
  it("returns the union of close active events above the similarity threshold", async () => {
    const now = Date.now();
    const { ctx, query } = fakePorts({
      matches: (vector) =>
        vector[0] === "Debate electoral".length
          ? [
              { id: "debate", score: 0.82, metadata: { updatedAtMs: now } },
              { id: "unrelated", score: CANDIDATE_SIMILARITY_THRESHOLD - 0.05, metadata: { updatedAtMs: now } },
            ]
          : [{ id: "pensiones", score: 0.71, metadata: { updatedAtMs: now } }],
    });
    const ids = await findCandidateEventsForTexts(ctx, ["Debate electoral", "Subida de las pensiones"]);
    expect(query).toHaveBeenCalledTimes(2);
    expect(ids.sort()).toEqual(["debate", "pensiones"]);
  });

  it("ignores events outside the 3-day window", async () => {
    const old = Date.now() - 4 * 24 * 60 * 60 * 1000;
    const { ctx } = fakePorts({ matches: () => [{ id: "old", score: 0.95, metadata: { updatedAtMs: old } }] });
    expect(await findCandidateEventsForTexts(ctx, ["x"])).toEqual([]);
  });

  it("never throws: an embeddings outage only means no extra candidates", async () => {
    const { ctx } = fakePorts({ embeddingsFail: true });
    await expect(findCandidateEventsForTexts(ctx, ["x"])).resolves.toEqual([]);
  });

  it("is a no-op without embeddings or vector index", async () => {
    expect(await findCandidateEventsForTexts({}, ["x"])).toEqual([]);
  });
});

describe("upsertEventEmbedding", () => {
  it("stores section and update time as metadata for the 3-day filter", async () => {
    const { ctx, upsert } = fakePorts({});
    await upsertEventEmbedding(ctx, "event-1", [0.1, 0.2], "nacional", "2026-11-27T10:00:00Z");
    expect(upsert).toHaveBeenCalledWith([
      {
        id: "event-1",
        values: [0.1, 0.2],
        metadata: { section: "nacional", updatedAtMs: Date.parse("2026-11-27T10:00:00Z") },
      },
    ]);
  });
});

describe("Cloudflare adapters (Workers AI + Vectorize)", () => {
  it("Workers AI embeddings batch texts in chunks of 50 and preserve order", async () => {
    const run = vi.fn(async (_model: string, input: { text: string[] }) => ({ data: input.text.map(fakeVector) }));
    const embeddings = workersAiEmbeddings({ run } as unknown as Ai);
    const texts = Array.from({ length: 120 }, (_, i) => `texto ${i}`);
    const vectors = await embeddings.embed(texts);
    expect(run).toHaveBeenCalledTimes(3);
    expect(vectors).toHaveLength(120);
    expect(vectors?.[119]?.[0]).toBe("texto 119".length);
  });

  it("Vectorize queries ask for metadata and map matches to the port", async () => {
    const query = vi.fn(async () => ({ matches: [{ id: "e1", score: 0.9, metadata: { updatedAtMs: 1 } }], count: 1 }));
    const index = vectorizeIndex({ query, upsert: vi.fn() } as unknown as VectorizeIndex);
    expect(await index.query([1, 2], { topK: 3 })).toEqual([{ id: "e1", score: 0.9, metadata: { updatedAtMs: 1 } }]);
    expect(query).toHaveBeenCalledWith([1, 2], { topK: 3, returnMetadata: "all" });
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { openSqlite, sqliteDatabase } from "../src/adapters/node/sqlite.ts";
import { sqlVectorIndex } from "../src/adapters/sql/vectors.ts";
import { apiEmbeddings, createEmbeddingsFromVars } from "../src/adapters/llm/embeddings.ts";
import { findCandidateEventsForTexts } from "../src/llm/embeddings.ts";

let raw: DatabaseSync | undefined;
afterEach(() => {
  raw?.close();
  raw = undefined;
  vi.unstubAllGlobals();
});

function memoryDb() {
  raw = openSqlite(":memory:");
  return sqliteDatabase(raw);
}

describe("SQL vector index", () => {
  it("returns the closest vectors by cosine similarity, with metadata", async () => {
    const index = sqlVectorIndex(memoryDb());
    await index.upsert([
      { id: "pensiones", values: [1, 0, 0], metadata: { section: "economia", updatedAtMs: 1 } },
      { id: "elecciones", values: [0, 1, 0], metadata: { section: "nacional", updatedAtMs: 2 } },
      { id: "mixto", values: [1, 1, 0], metadata: { section: "nacional", updatedAtMs: 3 } },
    ]);
    const matches = await index.query([1, 0.1, 0], { topK: 2 });
    expect(matches.map((m) => m.id)).toEqual(["pensiones", "mixto"]);
    expect(matches[0]?.score).toBeCloseTo(0.995, 3);
    expect(matches[0]?.metadata).toEqual({ section: "economia", updatedAtMs: 1 });
  });

  it("keeps vectors across instances (persisted, not just cached) and replaces on upsert", async () => {
    const db = memoryDb();
    await sqlVectorIndex(db).upsert([{ id: "a", values: [0, 1] }]);
    await sqlVectorIndex(db).upsert([{ id: "a", values: [1, 0] }]);
    const matches = await sqlVectorIndex(db).query([1, 0], { topK: 5 });
    expect(matches).toHaveLength(1);
    expect(matches[0]?.score).toBeCloseTo(1);
  });

  it("ignores vectors of another size (a changed embeddings model)", async () => {
    const index = sqlVectorIndex(memoryDb());
    await index.upsert([{ id: "viejo", values: [1, 0, 0, 0] }]);
    expect(await index.query([1, 0], { topK: 3 })).toEqual([]);
  });

  it("drops entries older than the retention window", async () => {
    const db = memoryDb();
    const index = sqlVectorIndex(db, { retentionDays: 1, cacheTtlMs: 0 });
    await index.upsert([{ id: "a", values: [1, 0] }]);
    raw!.prepare("UPDATE vector_index SET updated_at = ?").run(Date.now() - 2 * 24 * 60 * 60 * 1000);
    expect(await index.query([1, 0], { topK: 3 })).toEqual([]);
  });
});

describe("API embeddings (OpenAI-compatible /embeddings)", () => {
  it("batches requests and keeps the input order", async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { input: string[]; dimensions?: number };
      // Answer out of order on purpose: the adapter must sort by index
      const data = body.input.map((t, index) => ({ index, embedding: [t.length, index] })).reverse();
      return new Response(JSON.stringify({ data }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const embeddings = apiEmbeddings({ name: "openai", baseUrl: "https://api.openai.com/v1", apiKey: "sk-x", model: "text-embedding-3-small", dimensions: 1024 });
    const texts = Array.from({ length: 70 }, (_, i) => "t".repeat(i + 1));
    const vectors = await embeddings.embed(texts);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(vectors?.[69]).toEqual([70, 5]);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1].body))).toMatchObject({ model: "text-embedding-3-small", dimensions: 1024 });
    expect(embeddings.model).toBe("openai:text-embedding-3-small");
  });

  it("is configured from EMBEDDINGS with the provider's own credentials", () => {
    expect(createEmbeddingsFromVars({})).toBeUndefined();
    expect(createEmbeddingsFromVars({ EMBEDDINGS: "openai:text-embedding-3-small" })).toBeUndefined();
    expect(createEmbeddingsFromVars({ EMBEDDINGS: "openai:text-embedding-3-small", OPENAI_API_KEY: "sk-test-0123456789" })?.model).toBe(
      "openai:text-embedding-3-small"
    );
    const local = createEmbeddingsFromVars({
      EMBEDDINGS: "ollama:bge-m3",
      LLM_PROVIDER_OLLAMA_BASE_URL: "http://localhost:11434/v1",
    } as never);
    expect(local?.model).toBe("ollama:bge-m3");
  });
});

describe("semantic clustering on Node (embeddings + SQL index)", () => {
  it("finds active events close to new documents", async () => {
    const vectorFor = (t: string) => (t.includes("pensiones") ? [1, 0] : [0, 1]);
    const embeddings = { model: "fake", embed: async (texts: string[]) => texts.map(vectorFor) };
    const vectors = sqlVectorIndex(memoryDb());
    await vectors.upsert([{ id: "evento-pensiones", values: [1, 0], metadata: { updatedAtMs: Date.now() } }]);
    expect(await findCandidateEventsForTexts({ embeddings, vectors }, ["Suben las pensiones", "Otra cosa"])).toEqual([
      "evento-pensiones",
    ]);
  });
});

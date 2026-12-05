import type { AppContext } from "../../ports/context.ts";
import type { BlobStore, KeyValueStore } from "../../ports/storage.ts";
import type { Embeddings, VectorIndex } from "../../ports/vectors.ts";
import { createLlmClientFromVars } from "../llm/config.ts";
import { scheduleFromVars } from "../../schedule.ts";
import { llmCallRecorder } from "../../llm/usage.ts";
import type { Env } from "./env.ts";

/** Workers KV behind the KeyValueStore port. */
export function kvStore(ns: KVNamespace): KeyValueStore {
  return {
    get: (key) => ns.get(key, "text"),
    put: (key, value, options) =>
      ns.put(key, value, options?.ttlSeconds ? { expirationTtl: options.ttlSeconds } : undefined),
    delete: (key) => ns.delete(key),
  };
}

/** R2 behind the BlobStore port. */
export function r2Store(bucket: R2Bucket): BlobStore {
  return {
    async get(key) {
      const obj = await bucket.get(key);
      return obj ? obj.text() : null;
    },
    async put(key, body, options) {
      await bucket.put(key, body, {
        httpMetadata: options?.contentType ? { contentType: options.contentType } : undefined,
        customMetadata: options?.metadata,
      });
    },
  };
}

/** Multilingual embeddings via Workers AI (bge-m3, 1024 dims), at most 50 texts per call. */
export const WORKERS_AI_EMBEDDING_MODEL = "@cf/baai/bge-m3";
const EMBEDDING_BATCH = 50;
const EMBEDDING_MAX_CHARS = 2000;

export function workersAiEmbeddings(ai: Ai, model = WORKERS_AI_EMBEDDING_MODEL): Embeddings {
  return {
    model,
    async embed(texts) {
      if (texts.length === 0) return [];
      const vectors: number[][] = [];
      for (let i = 0; i < texts.length; i += EMBEDDING_BATCH) {
        const chunk = texts.slice(i, i + EMBEDDING_BATCH).map((t) => t.trim().slice(0, EMBEDDING_MAX_CHARS) || "-");
        const result = (await ai.run(model as keyof AiModels, { text: chunk } as never)) as { data?: number[][] };
        if (!Array.isArray(result?.data) || result.data.length !== chunk.length) return null;
        vectors.push(...result.data);
      }
      return vectors;
    },
  };
}

/** Vectorize behind the VectorIndex port. */
export function vectorizeIndex(index: VectorizeIndex): VectorIndex {
  return {
    async query(vector, { topK }) {
      const res = await index.query(vector, { topK, returnMetadata: "all" });
      return res.matches.map((m) => ({
        id: m.id,
        score: m.score,
        metadata: m.metadata as Record<string, unknown> | undefined,
      }));
    },
    async upsert(items) {
      await index.upsert(items);
    },
  };
}

/** Builds the runtime-agnostic context from the Worker bindings. Cheap: call it per request/run. */
export function createCloudflareContext(env: Env): AppContext {
  return {
    config: {
      environment: env.ENVIRONMENT ?? "development",
      adminToken: env.ADMIN_TOKEN,
      schedule: scheduleFromVars(env),
    },
    // D1 already has the shape of the Database port
    db: env.DB,
    kv: kvStore(env.EDITION_KV),
    blobs: env.RAW_DOCS ? r2Store(env.RAW_DOCS) : undefined,
    embeddings: env.AI ? workersAiEmbeddings(env.AI) : undefined,
    vectors: env.VECTOR_INDEX ? vectorizeIndex(env.VECTOR_INDEX) : undefined,
    // Every LLM attempt is recorded in llm_calls (tokens, cost, latency) to compare providers
    llm: createLlmClientFromVars(env, { onCall: llmCallRecorder(env.DB) }),
  };
}

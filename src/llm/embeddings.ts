import type { Env } from "../types.ts";

/**
 * Multilingual embeddings via Cloudflare Workers AI (@cf/baai/bge-m3).
 * Used for §3.3 semantic clustering across ES/EN/FR/DE sources in Vectorize.
 */
export const EMBEDDING_MODEL = "@cf/baai/bge-m3";

export async function generateEmbedding(env: Env, text: string): Promise<number[] | null> {
  if (!env.AI) {
    return null;
  }

  const clipped = text.trim().slice(0, 2000);
  if (!clipped) return null;

  const result = (await env.AI.run(EMBEDDING_MODEL as keyof AiModels, {
    text: [clipped],
  } as never)) as { data?: number[][] };

  const vector = result?.data?.[0];
  return Array.isArray(vector) ? vector : null;
}

export async function findSimilarActiveEvents(
  env: Env,
  vector: number[],
  topK = 5
): Promise<Array<{ eventId: string; score: number }>> {
  if (!env.VECTOR_INDEX) {
    return [];
  }

  const matches = await env.VECTOR_INDEX.query(vector, {
    topK,
    returnMetadata: "all",
  });

  const threeDaysAgoMs = Date.now() - 3 * 24 * 60 * 60 * 1000;

  return matches.matches
    .filter((m) => {
      const updatedMs = Number(m.metadata?.updatedAtMs ?? 0);
      return updatedMs === 0 || updatedMs >= threeDaysAgoMs;
    })
    .map((m) => ({
      eventId: m.id,
      score: m.score,
    }));
}

export async function upsertEventEmbedding(
  env: Env,
  eventId: string,
  vector: number[],
  section: string,
  updatedAtIso: string
): Promise<void> {
  if (!env.VECTOR_INDEX) return;

  await env.VECTOR_INDEX.upsert([
    {
      id: eventId,
      values: vector,
      metadata: {
        section,
        updatedAtMs: Date.parse(updatedAtIso) || Date.now(),
      },
    },
  ]);
}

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

/** Batch embeddings (bge-m3 accepts up to 100 texts per call). Returns null when AI is unavailable. */
export async function generateEmbeddings(env: Env, texts: string[]): Promise<number[][] | null> {
  if (!env.AI || texts.length === 0) return null;
  const vectors: number[][] = [];
  for (let i = 0; i < texts.length; i += 50) {
    const chunk = texts.slice(i, i + 50).map((t) => t.trim().slice(0, 2000) || "-");
    const result = (await env.AI.run(EMBEDDING_MODEL as keyof AiModels, {
      text: chunk,
    } as never)) as { data?: number[][] };
    if (!Array.isArray(result?.data) || result.data.length !== chunk.length) return null;
    vectors.push(...result.data);
  }
  return vectors;
}

/** Minimum cosine similarity for an active event to be offered to the clustering LLM. */
export const CANDIDATE_SIMILARITY_THRESHOLD = 0.6;

/**
 * §3.3: for each new document, the semantically closest active events of the last 3 days.
 * Never throws: semantic retrieval only widens the candidate list and must not block an edition.
 */
export async function findCandidateEventsForTexts(
  env: Env,
  texts: string[],
  topKPerText = 3
): Promise<string[]> {
  if (!env.AI || !env.VECTOR_INDEX || texts.length === 0) return [];
  try {
    const vectors = await generateEmbeddings(env, texts);
    if (!vectors) return [];
    const ids = new Set<string>();
    for (const vector of vectors) {
      const matches = await findSimilarActiveEvents(env, vector, topKPerText);
      for (const m of matches) {
        if (m.score >= CANDIDATE_SIMILARITY_THRESHOLD) ids.add(m.eventId);
      }
    }
    return [...ids];
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "semantic_candidates_error",
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return [];
  }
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

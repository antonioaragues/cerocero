import type { AppContext } from "../ports/context.ts";

/**
 * §3.3 semantic clustering across ES/EN/FR/DE sources. The embeddings model and the vector index
 * come from the context (Workers AI + Vectorize on Cloudflare); without them clustering relies on
 * recency only.
 */
type SemanticDeps = Pick<AppContext, "embeddings" | "vectors">;

/** Batch embeddings; null when no embeddings provider is available. */
export async function generateEmbeddings(ctx: Pick<AppContext, "embeddings">, texts: string[]): Promise<number[][] | null> {
  if (!ctx.embeddings || texts.length === 0) return null;
  return ctx.embeddings.embed(texts);
}

/** Minimum cosine similarity for an active event to be offered to the clustering LLM. */
export const CANDIDATE_SIMILARITY_THRESHOLD = 0.6;

/**
 * For each new document, the semantically closest active events of the last 3 days.
 * Never throws: semantic retrieval only widens the candidate list and must not block an edition.
 */
export async function findCandidateEventsForTexts(
  ctx: SemanticDeps,
  texts: string[],
  topKPerText = 3
): Promise<string[]> {
  if (!ctx.embeddings || !ctx.vectors || texts.length === 0) return [];
  try {
    const vectors = await generateEmbeddings(ctx, texts);
    if (!vectors) return [];
    const ids = new Set<string>();
    for (const vector of vectors) {
      const matches = await findSimilarActiveEvents(ctx, vector, topKPerText);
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
  ctx: Pick<AppContext, "vectors">,
  vector: number[],
  topK = 5
): Promise<Array<{ eventId: string; score: number }>> {
  if (!ctx.vectors) return [];

  const matches = await ctx.vectors.query(vector, { topK });
  const threeDaysAgoMs = Date.now() - 3 * 24 * 60 * 60 * 1000;

  return matches
    .filter((m) => {
      const updatedMs = Number(m.metadata?.updatedAtMs ?? 0);
      return updatedMs === 0 || updatedMs >= threeDaysAgoMs;
    })
    .map((m) => ({ eventId: m.id, score: m.score }));
}

export async function upsertEventEmbedding(
  ctx: Pick<AppContext, "vectors">,
  eventId: string,
  vector: number[],
  section: string,
  updatedAtIso: string
): Promise<void> {
  if (!ctx.vectors) return;

  await ctx.vectors.upsert([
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

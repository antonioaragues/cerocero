/**
 * Port: text embeddings. The model (and therefore the vector space) is configuration: changing it
 * means rebuilding the vector index.
 */
export interface Embeddings {
  readonly model: string;
  /** One vector per text, in order; null when the provider is unavailable */
  embed(texts: string[]): Promise<number[][] | null>;
}

export interface VectorMatch {
  id: string;
  score: number;
  metadata?: Record<string, unknown>;
}

/** Port: vector index (cosine similarity) of active events, for semantic clustering. */
export interface VectorIndex {
  query(vector: number[], options: { topK: number }): Promise<VectorMatch[]>;
  upsert(items: Array<{ id: string; values: number[]; metadata?: Record<string, string | number> }>): Promise<void>;
}

import type { Database } from "../../ports/database.ts";
import type { VectorIndex, VectorMatch } from "../../ports/vectors.ts";

/**
 * Vector index as a table of the database (SQLite, libSQL/Turso, D1), for runtimes without
 * Vectorize. Vectors are stored as base64 Float32 and searched by brute-force cosine similarity
 * in memory: a few thousand active events take milliseconds. Entries not updated for
 * `retentionDays` are deleted, since clustering only looks at the last days anyway.
 */
export interface SqlVectorIndexOptions {
  retentionDays?: number;
  /** How long the in-memory copy is trusted before reloading (other processes may write) */
  cacheTtlMs?: number;
}

interface Entry {
  id: string;
  values: Float32Array;
  norm: number;
  metadata: Record<string, unknown>;
}

function encode(values: number[]): string {
  const bytes = new Uint8Array(new Float32Array(values).buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

function decode(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

function norm(values: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i]! * values[i]!;
  return Math.sqrt(sum);
}

export function sqlVectorIndex(db: Database, options: SqlVectorIndexOptions = {}): VectorIndex {
  const retentionMs = (options.retentionDays ?? 7) * 24 * 60 * 60 * 1000;
  const cacheTtlMs = options.cacheTtlMs ?? 60_000;
  let ready: Promise<void> | null = null;
  let cache: { at: number; entries: Map<string, Entry> } | null = null;

  const init = () =>
    (ready ??= db
      .prepare(
        "CREATE TABLE IF NOT EXISTS vector_index (id TEXT PRIMARY KEY, vector TEXT NOT NULL, metadata TEXT NOT NULL, updated_at INTEGER NOT NULL)"
      )
      .run()
      .then(() => undefined));

  async function load(): Promise<Map<string, Entry>> {
    await init();
    if (cache && Date.now() - cache.at < cacheTtlMs) return cache.entries;
    const res = await db
      .prepare("SELECT id, vector, metadata FROM vector_index WHERE updated_at >= ?")
      .bind(Date.now() - retentionMs)
      .all<{ id: string; vector: string; metadata: string }>();
    const entries = new Map<string, Entry>();
    for (const row of res.results ?? []) {
      const values = decode(row.vector);
      entries.set(row.id, { id: row.id, values, norm: norm(values), metadata: JSON.parse(row.metadata) });
    }
    cache = { at: Date.now(), entries };
    return entries;
  }

  return {
    async query(vector, { topK }) {
      const entries = await load();
      const queryNorm = norm(vector);
      if (queryNorm === 0) return [];
      const scored: VectorMatch[] = [];
      for (const entry of entries.values()) {
        if (entry.values.length !== vector.length || entry.norm === 0) continue;
        let dot = 0;
        for (let i = 0; i < vector.length; i++) dot += vector[i]! * entry.values[i]!;
        scored.push({ id: entry.id, score: dot / (queryNorm * entry.norm), metadata: entry.metadata });
      }
      return scored.sort((a, b) => b.score - a.score).slice(0, topK);
    },

    async upsert(items) {
      await init();
      const now = Date.now();
      await db.batch([
        ...items.map((item) =>
          db
            .prepare("INSERT OR REPLACE INTO vector_index (id, vector, metadata, updated_at) VALUES (?, ?, ?, ?)")
            .bind(item.id, encode(item.values), JSON.stringify(item.metadata ?? {}), now)
        ),
        db.prepare("DELETE FROM vector_index WHERE updated_at < ?").bind(now - retentionMs),
      ]);
      if (cache) {
        for (const item of items) {
          const values = new Float32Array(item.values);
          cache.entries.set(item.id, { id: item.id, values, norm: norm(values), metadata: { ...item.metadata } });
        }
      }
    },
  };
}

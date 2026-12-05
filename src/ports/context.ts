import type { Database } from "./database.ts";
import type { LlmClient } from "./llm.ts";
import type { BlobStore, KeyValueStore } from "./storage.ts";
import type { Embeddings, VectorIndex } from "./vectors.ts";
import type { ScheduleConfig } from "../schedule.ts";

export interface AppConfig {
  /** "development" enables the demo edition and local-only admin actions */
  environment: string;
  /** Protects /api/admin/*; without it admin is only open in development */
  adminToken?: string;
  /** Edition hours and live updates for the scheduler tick; DEFAULT_SCHEDULE when absent */
  schedule?: ScheduleConfig;
}

/**
 * Everything the core (pipeline, edition, repository) needs from the outside world.
 * Each runtime builds one from its own resources: see `src/adapters/cloudflare/context.ts`.
 */
export interface AppContext {
  config: AppConfig;
  db: Database;
  kv: KeyValueStore;
  /** Optional: without it, original texts stay in the database for a week */
  blobs?: BlobStore;
  /** Optional: without them, clustering relies on recency only */
  embeddings?: Embeddings;
  vectors?: VectorIndex;
  llm: LlmClient;
}

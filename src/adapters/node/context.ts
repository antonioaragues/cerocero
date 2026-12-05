import { join } from "node:path";
import type { AppContext } from "../../ports/context.ts";
import type { Database } from "../../ports/database.ts";
import { createLlmClientFromVars, type LlmVars } from "../llm/config.ts";
import { scheduleFromVars, type ScheduleVars } from "../../schedule.ts";
import { llmCallRecorder } from "../../llm/usage.ts";
import { createEmbeddingsFromVars, type EmbeddingsVars } from "../llm/embeddings.ts";
import { sqlKv } from "../sql/kv.ts";
import { sqlVectorIndex } from "../sql/vectors.ts";
import { fileBlobStore } from "./stores.ts";

/** Runtime configuration from environment variables (see .env.example). */
export interface NodeConfig extends LlmVars, ScheduleVars, EmbeddingsVars {
  PORT?: string;
  HOST?: string;
  /** Directory for the SQLite file and the blob store (a volume in Docker) */
  DATA_DIR?: string;
  /** Project root with index.html, public/ and migrations/ */
  APP_ROOT?: string;
  /** libsql://… or https://… to use libSQL/Turso instead of a SQLite file (no disk needed) */
  DATABASE_URL?: string;
  DATABASE_AUTH_TOKEN?: string;
  ENVIRONMENT?: string;
  ADMIN_TOKEN?: string;
  /** "1" runs the 3-minute scheduler (radar + editions at EDITION_HOURS). Off by default: it spends LLM credits. */
  ENABLE_SCHEDULER?: string;
  /** "none" keeps original texts in the database only (as Cloudflare without R2); needed without a disk */
  BLOB_STORE?: string;
}

/**
 * AppContext for a Node process. The database (a SQLite file or libSQL/Turso) also holds the
 * key-value store, the job state and, with EMBEDDINGS configured, the vector index for semantic
 * clustering; without EMBEDDINGS, clustering relies on recency only. Blobs go to the filesystem.
 */
export function createNodeContext(db: Database, config: NodeConfig, dataDir: string): AppContext {
  const embeddings = createEmbeddingsFromVars(config);
  return {
    config: {
      environment: config.ENVIRONMENT || "production",
      adminToken: config.ADMIN_TOKEN || undefined,
      schedule: scheduleFromVars(config),
    },
    db,
    kv: sqlKv(db),
    blobs: config.BLOB_STORE === "none" ? undefined : fileBlobStore(join(dataDir, "blobs")),
    ...(embeddings ? { embeddings, vectors: sqlVectorIndex(db) } : {}),
    llm: createLlmClientFromVars(config, { onCall: llmCallRecorder(db) }),
  };
}

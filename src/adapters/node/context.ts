import type { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import type { AppContext } from "../../ports/context.ts";
import { createLlmClientFromVars, type LlmVars } from "../llm/config.ts";
import { scheduleFromVars, type ScheduleVars } from "../../schedule.ts";
import { llmCallRecorder } from "../../llm/usage.ts";
import { sqliteDatabase } from "./sqlite.ts";
import { fileBlobStore, sqliteKv } from "./stores.ts";

/** Runtime configuration from environment variables (see .env.example). */
export interface NodeConfig extends LlmVars, ScheduleVars {
  PORT?: string;
  HOST?: string;
  /** Directory for the SQLite file and the blob store (a volume in Docker) */
  DATA_DIR?: string;
  /** Project root with index.html, public/ and migrations/ */
  APP_ROOT?: string;
  ENVIRONMENT?: string;
  ADMIN_TOKEN?: string;
  /** "1" runs the 3-minute scheduler (radar + editions at EDITION_HOURS). Off by default: it spends LLM credits. */
  ENABLE_SCHEDULER?: string;
  /** "none" keeps original texts in the database only (as Cloudflare without R2) */
  BLOB_STORE?: string;
}

/**
 * AppContext for a single Node process: SQLite for data, key-value and jobs; the filesystem for
 * blobs. Embeddings and vector index are not wired yet (semantic clustering falls back to recency,
 * as in local Cloudflare development).
 */
export function createNodeContext(raw: DatabaseSync, config: NodeConfig, dataDir: string): AppContext {
  const db = sqliteDatabase(raw);
  return {
    config: {
      environment: config.ENVIRONMENT || "production",
      adminToken: config.ADMIN_TOKEN || undefined,
      schedule: scheduleFromVars(config),
    },
    db,
    kv: sqliteKv(raw),
    blobs: config.BLOB_STORE === "none" ? undefined : fileBlobStore(join(dataDir, "blobs")),
    llm: createLlmClientFromVars(config, { onCall: llmCallRecorder(db) }),
  };
}

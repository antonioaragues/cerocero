import type { EditionJobParams, RefreshJobParams } from "../../types.ts";
import type { LlmVars } from "../llm/config.ts";
import type { ScheduleVars } from "../../schedule.ts";

/** Cloudflare Worker bindings. Only the Cloudflare adapter layer sees this type. */
export interface Env extends LlmVars, ScheduleVars {
  ASSETS: Fetcher;
  DB: D1Database;
  /** Optional: without R2 the original texts are kept in D1 (documents.raw_text) for a week */
  RAW_DOCS?: R2Bucket;
  EDITION_KV: KVNamespace;
  VECTOR_INDEX?: VectorizeIndex;
  AI?: Ai;
  EDITION_WORKFLOW: Workflow<EditionJobParams>;
  LIVE_EVENT_WORKFLOW: Workflow<RefreshJobParams>;
  ADMIN_TOKEN?: string;
  ENVIRONMENT?: string;
}

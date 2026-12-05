/**
 * cerocero on Node (≥ 24): one process with the API, the PWA and, optionally, the scheduler.
 *
 *   node --env-file-if-exists=.env src/adapters/node/main.ts
 *
 * Data lives in DATA_DIR (SQLite file + blobs), or in libSQL/Turso with DATABASE_URL. Same core,
 * same migrations as on Cloudflare.
 */
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { runSchedulerTick } from "../../jobs/tick.ts";
import { libsqlDatabase } from "../libsql/http.ts";
import { sqlJobScheduler } from "../sql/jobs.ts";
import { createNodeContext, type NodeConfig } from "./context.ts";
import { startCron } from "./jobs.ts";
import { createHttpServer } from "./server.ts";
import { applyMigrations, openSqlite, sqliteDatabase, sqliteScript, type MigrationTarget } from "./sqlite.ts";

const config = process.env as NodeConfig;
const appRoot = resolve(config.APP_ROOT ?? process.cwd());
const dataDir = resolve(config.DATA_DIR ?? join(appRoot, "data"));
const port = Number(config.PORT ?? 8787);
const host = config.HOST ?? "0.0.0.0";

const log = (event: Record<string, unknown>) => console.log(JSON.stringify(event));

mkdirSync(dataDir, { recursive: true });

/** libSQL/Turso when DATABASE_URL is set, otherwise a SQLite file in DATA_DIR. */
function openDatabase(): MigrationTarget & { kind: string; close(): void } {
  if (config.DATABASE_URL) {
    const db = libsqlDatabase({ url: config.DATABASE_URL, authToken: config.DATABASE_AUTH_TOKEN });
    return { kind: "libsql", db, execScript: db.execScript, close: () => {} };
  }
  const raw = openSqlite(join(dataDir, "cerocero.sqlite"));
  return { kind: "sqlite", db: sqliteDatabase(raw), execScript: sqliteScript(raw), close: () => raw.close() };
}

const database = openDatabase();
const migrated = await applyMigrations(database, join(appRoot, "migrations"));

const ctx = createNodeContext(database.db, config, dataDir);
const jobs = sqlJobScheduler(database.db, ctx);
// Jobs interrupted by a restart continue from their last finished step
const resumed = await jobs.resumePending();
const server = createHttpServer({ ctx, jobs }, appRoot);

const stopCron =
  config.ENABLE_SCHEDULER === "1"
    ? startCron((scheduledAt) => runSchedulerTick(ctx, jobs, scheduledAt, "node-*/3"))
    : null;

server.listen(port, host, () => {
  log({
    event: "server_started",
    url: `http://${host === "0.0.0.0" ? "localhost" : host}:${port}`,
    environment: ctx.config.environment,
    database: database.kind,
    dataDir,
    migrationsApplied: migrated,
    jobsResumed: resumed,
    scheduler: stopCron ? "on" : "off",
    llmConfigured: ctx.llm.isConfigured(),
    embeddings: ctx.embeddings?.model ?? null,
    blobStore: Boolean(ctx.blobs),
  });
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  log({ event: "shutdown", signal });
  stopCron?.();
  server.close();
  // Let running jobs finish their current step; anything left is resumed on the next start
  await Promise.race([jobs.idle(), new Promise((r) => setTimeout(r, 30_000))]);
  database.close();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

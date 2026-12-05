/**
 * cerocero on Node (≥ 24): one process with the API, the PWA and, optionally, the scheduler.
 *
 *   node --env-file-if-exists=.env src/adapters/node/main.ts
 *
 * Data lives in DATA_DIR (SQLite file + blobs). Same core, same migrations as on Cloudflare.
 */
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { runSchedulerTick } from "../../jobs/tick.ts";
import { createNodeContext, type NodeConfig } from "./context.ts";
import { inProcessScheduler, startCron } from "./jobs.ts";
import { createHttpServer } from "./server.ts";
import { applyMigrations, openSqlite } from "./sqlite.ts";

const config = process.env as NodeConfig;
const appRoot = resolve(config.APP_ROOT ?? process.cwd());
const dataDir = resolve(config.DATA_DIR ?? join(appRoot, "data"));
const port = Number(config.PORT ?? 8787);
const host = config.HOST ?? "0.0.0.0";

const log = (event: Record<string, unknown>) => console.log(JSON.stringify(event));

mkdirSync(dataDir, { recursive: true });
const raw = openSqlite(join(dataDir, "cerocero.sqlite"));
const migrated = applyMigrations(raw, join(appRoot, "migrations"));

const ctx = createNodeContext(raw, config, dataDir);
const jobs = inProcessScheduler(raw, ctx);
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
    dataDir,
    migrationsApplied: migrated,
    scheduler: stopCron ? "on" : "off",
    llmConfigured: ctx.llm.isConfigured(),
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
  // Let running jobs finish their current step; give up after 30 s
  await Promise.race([jobs.idle(), new Promise((r) => setTimeout(r, 30_000))]);
  raw.close();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

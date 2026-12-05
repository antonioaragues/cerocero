import type { DatabaseSync } from "node:sqlite";
import type { AppContext } from "../../ports/context.ts";
import type { JobName, JobParamsByName, JobScheduler, StepRunner } from "../../ports/jobs.ts";
import { runEditionJob } from "../../jobs/edition.ts";
import { runRefreshJob } from "../../jobs/refresh.ts";
import { inlineSteps } from "../inline/steps.ts";

type JobRunner<N extends JobName> = (ctx: AppContext, params: JobParamsByName[N], steps: StepRunner) => Promise<unknown>;

const RUNNERS: { [N in JobName]: JobRunner<N> } = {
  edition: runEditionJob,
  refresh: runRefreshJob,
};

export interface InProcessScheduler extends JobScheduler {
  /** Resolves when every job started by this process has finished (for shutdown and tests) */
  idle(): Promise<void>;
}

/**
 * Runs jobs in this process, in the background, recording their status in a `jobs` table of the
 * same SQLite file. Starting a job with an existing ID is a no-op, like Workflows. Jobs that were
 * running when the process stopped are marked «interrupted» on start-up; the next scheduler tick
 * starts fresh ones (steps are idempotent).
 */
export function inProcessScheduler(
  raw: DatabaseSync,
  ctx: AppContext,
  options: { steps?: StepRunner; runners?: Partial<typeof RUNNERS> } = {}
): InProcessScheduler {
  raw.exec(`CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    params TEXT NOT NULL,
    status TEXT NOT NULL,
    output TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  raw
    .prepare("UPDATE jobs SET status = 'interrupted', updated_at = ? WHERE status = 'running'")
    .run(new Date().toISOString());

  const insert = raw.prepare(
    "INSERT OR IGNORE INTO jobs (id, name, params, status, created_at, updated_at) VALUES (?, ?, ?, 'running', ?, ?)"
  );
  const finish = raw.prepare("UPDATE jobs SET status = ?, output = ?, error = ?, updated_at = ? WHERE id = ?");
  const select = raw.prepare("SELECT * FROM jobs WHERE id = ?");

  const steps = options.steps ?? inlineSteps();
  const runners = { ...RUNNERS, ...options.runners };
  const inFlight = new Set<Promise<void>>();

  return {
    async start(job, params, id) {
      const jobId = id ?? `${job}-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      if (Number(insert.run(jobId, job, JSON.stringify(params), now, now).changes) === 0) {
        return { id: jobId, started: false };
      }
      const runner = runners[job] as JobRunner<typeof job>;
      const run = runner(ctx, params, steps)
        .then((output) => {
          finish.run("complete", JSON.stringify(output ?? null), null, new Date().toISOString(), jobId);
        })
        .catch((err: unknown) => {
          const message = err instanceof Error ? err.message : String(err);
          finish.run("errored", null, message, new Date().toISOString(), jobId);
          console.error(JSON.stringify({ event: "job_failed", id: jobId, job, error: message }));
        })
        .finally(() => inFlight.delete(run));
      inFlight.add(run);
      return { id: jobId, started: true };
    },

    async status(id) {
      const row = select.get(id) as
        | { name: string; status: string; output: string | null; error: string | null; created_at: string; updated_at: string }
        | undefined;
      if (!row) return null;
      return {
        job: row.name,
        status: row.status,
        output: row.output ? JSON.parse(row.output) : null,
        error: row.error,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    },

    async idle() {
      while (inFlight.size) await Promise.allSettled([...inFlight]);
    },
  };
}

/**
 * Calls `tick` at every multiple of `everyMinutes` (UTC), like a cron of `*\/3 * * * *`.
 * A tick that is still running when the next one is due makes that one skip. Returns a stop function.
 */
export function startCron(tick: (scheduledAt: Date) => Promise<unknown>, everyMinutes = 3): () => void {
  const periodMs = everyMinutes * 60_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  let stopped = false;

  const scheduleNext = () => {
    if (stopped) return;
    const next = Math.ceil((Date.now() + 1) / periodMs) * periodMs;
    timer = setTimeout(async () => {
      if (!busy) {
        busy = true;
        try {
          await tick(new Date(next));
        } catch (err) {
          console.error(JSON.stringify({ event: "cron_tick_failed", error: err instanceof Error ? err.message : String(err) }));
        } finally {
          busy = false;
        }
      }
      scheduleNext();
    }, next - Date.now());
  };

  scheduleNext();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

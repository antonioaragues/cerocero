import type { AppContext } from "../../ports/context.ts";
import type { Database } from "../../ports/database.ts";
import { stepArgs, type JobName, type JobParamsByName, type JobScheduler, type StepOptions, type StepRunner } from "../../ports/jobs.ts";
import { runEditionJob } from "../../jobs/edition.ts";
import { runRefreshJob } from "../../jobs/refresh.ts";
import { inlineSteps } from "../inline/steps.ts";

type JobRunner<N extends JobName> = (ctx: AppContext, params: JobParamsByName[N], steps: StepRunner) => Promise<unknown>;

const RUNNERS: { [N in JobName]: JobRunner<N> } = {
  edition: runEditionJob,
  refresh: runRefreshJob,
};

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    params TEXT NOT NULL,
    status TEXT NOT NULL,
    output TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS job_steps (
    job_id TEXT NOT NULL,
    name TEXT NOT NULL,
    output TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    PRIMARY KEY (job_id, name)
  )`,
];

/**
 * StepRunner that stores each finished step's result in `job_steps`. Running the same job again
 * (after a crash or restart) skips the steps already done and returns their stored results, like
 * Cloudflare Workflows. Each new step still runs through `base` (retries, timeout).
 */
export function durableSteps(db: Database, jobId: string, base: StepRunner = inlineSteps()): StepRunner {
  return {
    async do<T>(name: string, optionsOrFn: StepOptions | (() => Promise<T>), maybeFn?: () => Promise<T>): Promise<T> {
      const { options, fn } = stepArgs(optionsOrFn, maybeFn);
      const done = await db
        .prepare("SELECT output FROM job_steps WHERE job_id = ? AND name = ?")
        .bind(jobId, name)
        .first<{ output: string }>();
      if (done) return JSON.parse(done.output) as T;
      const result = await base.do(name, options, fn);
      await db
        .prepare("INSERT OR REPLACE INTO job_steps (job_id, name, output, completed_at) VALUES (?, ?, ?, ?)")
        .bind(jobId, name, JSON.stringify(result ?? null), new Date().toISOString())
        .run();
      return result;
    },
  } as StepRunner;
}

export interface SqlJobScheduler extends JobScheduler {
  /** Resumes jobs left running by a previous process; returns the ids resumed */
  resumePending(): Promise<string[]>;
  /** Resolves when every job started by this process has finished (for shutdown and tests) */
  idle(): Promise<void>;
}

export interface SqlJobSchedulerOptions {
  /** Steps of new attempts (default: in-process with retries) */
  steps?: StepRunner;
  runners?: Partial<typeof RUNNERS>;
  /** Jobs older than this are not resumed but marked «interrupted»: their news is stale */
  maxResumeAgeMs?: number;
}

/**
 * Runs jobs in this process, in the background, keeping their status and step results in the
 * database. Starting a job with an existing ID is a no-op, like Workflows.
 */
export function sqlJobScheduler(db: Database, ctx: AppContext, options: SqlJobSchedulerOptions = {}): SqlJobScheduler {
  const runners = { ...RUNNERS, ...options.runners };
  const maxResumeAgeMs = options.maxResumeAgeMs ?? 2 * 60 * 60 * 1000;
  const inFlight = new Set<Promise<void>>();
  let ready: Promise<void> | null = null;
  const init = () => (ready ??= (async () => {
    for (const sql of SCHEMA) await db.prepare(sql).run();
  })());

  const finish = async (id: string, status: string, output: unknown, error: string | null) => {
    await db.batch([
      db
        .prepare("UPDATE jobs SET status = ?, output = ?, error = ?, updated_at = ? WHERE id = ?")
        .bind(status, output === undefined ? null : JSON.stringify(output ?? null), error, new Date().toISOString(), id),
      // Step results only matter while a job can still be resumed
      db.prepare("DELETE FROM job_steps WHERE job_id = ?").bind(id),
    ]);
  };

  function launch<N extends JobName>(id: string, job: N, params: JobParamsByName[N]) {
    const runner = runners[job] as JobRunner<N>;
    const run = runner(ctx, params, durableSteps(db, id, options.steps))
      .then((output) => finish(id, "complete", output, null))
      .catch(async (err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.error(JSON.stringify({ event: "job_failed", id, job, error: message }));
        await finish(id, "errored", undefined, message).catch(() => {});
      })
      .finally(() => inFlight.delete(run));
    inFlight.add(run);
  }

  return {
    async start(job, params, id) {
      await init();
      const jobId = id ?? `${job}-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      const res = await db
        .prepare(
          "INSERT OR IGNORE INTO jobs (id, name, params, status, created_at, updated_at) VALUES (?, ?, ?, 'running', ?, ?)"
        )
        .bind(jobId, job, JSON.stringify(params), now, now)
        .run();
      if ((res.meta.changes ?? 0) === 0) return { id: jobId, started: false };
      launch(jobId, job, params);
      return { id: jobId, started: true };
    },

    async status(id) {
      await init();
      const row = await db
        .prepare("SELECT name, status, output, error, created_at, updated_at FROM jobs WHERE id = ?")
        .bind(id)
        .first<{ name: string; status: string; output: string | null; error: string | null; created_at: string; updated_at: string }>();
      if (!row) return null;
      const steps = await db
        .prepare("SELECT COUNT(*) AS n FROM job_steps WHERE job_id = ?")
        .bind(id)
        .first<{ n: number }>();
      return {
        job: row.name,
        status: row.status,
        output: row.output ? JSON.parse(row.output) : null,
        error: row.error,
        stepsCompleted: Number(steps?.n ?? 0),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    },

    async resumePending() {
      await init();
      const res = await db
        .prepare("SELECT id, name, params, created_at FROM jobs WHERE status = 'running'")
        .all<{ id: string; name: JobName; params: string; created_at: string }>();
      const resumed: string[] = [];
      for (const row of res.results ?? []) {
        if (Date.now() - Date.parse(row.created_at) > maxResumeAgeMs || !(row.name in runners)) {
          await finish(row.id, "interrupted", undefined, "El proceso se detuvo y el trabajo es demasiado antiguo para retomarlo");
          continue;
        }
        launch(row.id, row.name, JSON.parse(row.params));
        resumed.push(row.id);
      }
      return resumed;
    },

    async idle() {
      while (inFlight.size) await Promise.allSettled([...inFlight]);
    },
  };
}

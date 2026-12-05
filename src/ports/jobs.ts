import type { EditionJobParams, RefreshJobParams } from "../types.ts";

/**
 * Port: running a job as named steps. Each step's result must be JSON-serialisable: a durable
 * runner (Cloudflare Workflows, or a job table in the database) may persist it and skip the step
 * when the job is resumed. Steps should therefore be idempotent.
 */
export interface StepOptions {
  /** Extra attempts after the first failure */
  retries?: number;
  /** Maximum duration of one attempt */
  timeoutMs?: number;
}

export interface StepRunner {
  do<T>(name: string, fn: () => Promise<T>): Promise<T>;
  do<T>(name: string, options: StepOptions, fn: () => Promise<T>): Promise<T>;
}

/** Normalises the two call forms of StepRunner.do. */
export function stepArgs<T>(
  optionsOrFn: StepOptions | (() => Promise<T>),
  maybeFn?: () => Promise<T>
): { options: StepOptions; fn: () => Promise<T> } {
  return typeof optionsOrFn === "function"
    ? { options: {}, fn: optionsOrFn }
    : { options: optionsOrFn, fn: maybeFn! };
}

/** Jobs the scheduler can start in the background. */
export interface JobParamsByName {
  edition: EditionJobParams;
  refresh: RefreshJobParams;
}

export type JobName = keyof JobParamsByName;

/**
 * Port: starting jobs in the background and asking for their status. With an `id`, starting the
 * same job twice is a no-op (a retried cron tick must not run an edition twice).
 */
export interface JobScheduler {
  start<N extends JobName>(job: N, params: JobParamsByName[N], id?: string): Promise<{ id: string; started: boolean }>;
  status(id: string): Promise<Record<string, unknown> | null>;
}

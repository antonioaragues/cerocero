import { stepArgs, type StepOptions, type StepRunner } from "../../ports/jobs.ts";

/**
 * StepRunner that runs each step in-process, with retries (exponential backoff) and a timeout per
 * attempt. Not durable: if the process dies, the job starts again from the first step. Steps are
 * idempotent by contract, so that is safe, just slower. A durable runner can later persist step
 * results in the database and skip the ones already done.
 */
export function inlineSteps(options: { baseDelayMs?: number; log?: (event: Record<string, unknown>) => void } = {}): StepRunner {
  const baseDelayMs = options.baseDelayMs ?? 5_000;
  const log = options.log ?? ((event) => console.log(JSON.stringify(event)));

  async function attempt<T>(fn: () => Promise<T>, timeoutMs?: number): Promise<T> {
    if (!timeoutMs) return fn();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`El paso superó ${timeoutMs} ms`)), timeoutMs);
    });
    try {
      return await Promise.race([fn(), timeout]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  return {
    async do<T>(name: string, optionsOrFn: StepOptions | (() => Promise<T>), maybeFn?: () => Promise<T>): Promise<T> {
      const { options: stepOptions, fn } = stepArgs(optionsOrFn, maybeFn);
      const retries = stepOptions.retries ?? 0;
      for (let i = 0; ; i++) {
        try {
          const result = await attempt(fn, stepOptions.timeoutMs);
          // Same contract as durable runners: a step's result must survive a JSON round trip
          return result === undefined ? result : (JSON.parse(JSON.stringify(result)) as T);
        } catch (err) {
          if (i >= retries) throw err;
          const delay = baseDelayMs * 2 ** i;
          log({ event: "step_retry", step: name, attempt: i + 1, delayMs: delay, error: err instanceof Error ? err.message : String(err) });
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    },
  } as StepRunner;
}

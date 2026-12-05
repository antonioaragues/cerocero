import type { WorkflowStep } from "cloudflare:workers";
import { stepArgs, type JobScheduler, type StepOptions, type StepRunner } from "../../ports/jobs.ts";
import type { Env } from "./env.ts";

/** Workflows step config from the portable StepOptions (retries with exponential backoff). */
export function workflowStepConfig(options: StepOptions): CloudflareWorkersModule.WorkflowStepConfig {
  return {
    retries: { limit: options.retries ?? 0, delay: "5 seconds", backoff: "exponential" },
    ...(options.timeoutMs ? { timeout: options.timeoutMs } : {}),
  };
}

/** Cloudflare Workflows behind the StepRunner port: each step is durable and replayed on resume. */
export function workflowSteps(step: WorkflowStep): StepRunner {
  return {
    do<T>(name: string, optionsOrFn: StepOptions | (() => Promise<T>), maybeFn?: () => Promise<T>): Promise<T> {
      const { options, fn } = stepArgs(optionsOrFn, maybeFn);
      // Step results are JSON by contract (see ports/jobs.ts); Workflows' own type demands it too
      const run = fn as unknown as () => Promise<Rpc.Serializable<T>>;
      const hasOptions = options.retries !== undefined || options.timeoutMs !== undefined;
      return (hasOptions ? step.do(name, workflowStepConfig(options), run) : step.do(name, run)) as Promise<T>;
    },
  };
}

/** The two Workflow bindings behind the JobScheduler port. */
export function workflowScheduler(env: Env): JobScheduler {
  const bindings = { edition: env.EDITION_WORKFLOW, refresh: env.LIVE_EVENT_WORKFLOW } as const;

  return {
    async start(job, params, id) {
      const workflow = bindings[job] as Workflow<typeof params>;
      try {
        const instance = await workflow.create(id ? { id, params } : { params });
        return { id: instance.id, started: true };
      } catch (err) {
        // An existing instance with the same ID means this tick already ran (cron retry)
        console.log(
          JSON.stringify({
            event: "workflow_start_skipped",
            id,
            error: err instanceof Error ? err.message : String(err),
          })
        );
        if (!id) throw err;
        return { id, started: false };
      }
    },

    async status(id) {
      for (const workflow of Object.values(bindings)) {
        try {
          const instance = await workflow.get(id);
          return (await instance.status()) as unknown as Record<string, unknown>;
        } catch {
          // Try the next workflow binding
        }
      }
      return null;
    },
  };
}

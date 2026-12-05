import { WorkflowEntrypoint, WorkflowStep } from "cloudflare:workers";
import type { WorkflowEvent } from "cloudflare:workers";
import type { RefreshJobParams } from "../../types.ts";
import { runRefreshJob } from "../../jobs/refresh.ts";
import type { Env } from "./env.ts";
import { createCloudflareContext } from "./context.ts";
import { workflowSteps } from "./jobs.ts";

/** The focused refresh / live job (src/jobs/refresh.ts) as a durable Cloudflare Workflow. */
export class LiveEventWorkflow extends WorkflowEntrypoint<Env, RefreshJobParams> {
  async run(event: WorkflowEvent<RefreshJobParams>, step: WorkflowStep) {
    return runRefreshJob(createCloudflareContext(this.env), event.payload, workflowSteps(step));
  }
}

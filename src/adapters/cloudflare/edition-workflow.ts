import { WorkflowEntrypoint, WorkflowStep } from "cloudflare:workers";
import type { WorkflowEvent } from "cloudflare:workers";
import type { EditionJobParams } from "../../types.ts";
import { runEditionJob } from "../../jobs/edition.ts";
import type { Env } from "./env.ts";
import { createCloudflareContext } from "./context.ts";
import { workflowSteps } from "./jobs.ts";

/** The edition job (src/jobs/edition.ts) as a durable Cloudflare Workflow. */
export class EditionWorkflow extends WorkflowEntrypoint<Env, EditionJobParams> {
  async run(event: WorkflowEvent<EditionJobParams>, step: WorkflowStep) {
    return runEditionJob(createCloudflareContext(this.env), event.payload, workflowSteps(step));
  }
}

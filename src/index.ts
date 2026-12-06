/**
 * Cloudflare Worker entry point. A thin layer: it builds the AppContext and the JobScheduler from
 * the bindings, delegates /api/* and /historia/* to the portable handler (src/http/app.ts), serves the PWA from
 * Static Assets and runs the scheduler tick from the Cron Trigger. Everything else is the core.
 */
import type { Env } from "./adapters/cloudflare/env.ts";
import { createCloudflareContext } from "./adapters/cloudflare/context.ts";
import { workflowScheduler } from "./adapters/cloudflare/jobs.ts";
import { handleAppRequest } from "./http/app.ts";
import { runSchedulerTick } from "./jobs/tick.ts";

export { EditionWorkflow } from "./adapters/cloudflare/edition-workflow.ts";
export { LiveEventWorkflow } from "./adapters/cloudflare/live-event-workflow.ts";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const response = await handleAppRequest(request, {
      ctx: createCloudflareContext(env),
      jobs: workflowScheduler(env),
    });
    // Serve PWA static assets from public/
    return response ?? env.ASSETS.fetch(request);
  },

  /** Scheduler tick (§7): radar every 3 minutes, editions at EDITION_HOURS, see planScheduledAction. */
  async scheduled(controller: ScheduledController, env: Env, execution: ExecutionContext): Promise<void> {
    execution.waitUntil(
      runSchedulerTick(
        createCloudflareContext(env),
        workflowScheduler(env),
        new Date(controller.scheduledTime),
        controller.cron
      )
    );
  },
} satisfies ExportedHandler<Env>;

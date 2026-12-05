import type { AppContext } from "../ports/context.ts";
import type { JobScheduler } from "../ports/jobs.ts";
import { getSourcesByTier } from "../sources/catalog.ts";
import {
  expireStaleLiveEvents,
  getActiveLiveEvents,
  pruneOldRawText,
  retireStaleDocuments,
  seedSourceCatalog,
} from "../db/repository.ts";
import { ingestSources } from "../pipeline/ingest.ts";
import { pruneOldLlmCalls } from "../llm/usage.ts";
import { planScheduledAction, jobInstanceId } from "../schedule.ts";

export interface RadarTickResult {
  radarSourcesChecked: number;
  newDocuments: number;
  failedFeeds: number;
  staleDocumentsRetired: number;
  liveEventsExpired: number;
}

/**
 * Zero-LLM radar tick (§7 «Radar rápido»): conditional polling of the fast sources so their new
 * documents are already stored when a refresh, live update or edition needs them.
 */
export async function runFastRadarTick(ctx: AppContext): Promise<RadarTickResult> {
  await seedSourceCatalog(ctx.db);
  const liveEventsExpired = await expireStaleLiveEvents(ctx.db);
  const staleDocumentsRetired = await retireStaleDocuments(ctx.db);
  await pruneOldRawText(ctx.db);
  await pruneOldLlmCalls(ctx.db).catch(() => 0);
  const radar = await ingestSources(ctx, getSourcesByTier("radar"), { itemsPerFeed: 8 });
  return {
    radarSourcesChecked: radar.sourcesChecked,
    newDocuments: radar.newDocumentsCount,
    failedFeeds: radar.failedFeeds,
    staleDocumentsRetired,
    liveEventsExpired,
  };
}

/**
 * One scheduler tick (every 3 minutes): zero-LLM radar, then at most one background job according
 * to the 3-speed plan (§7). Job IDs are derived from the tick time, so a retried tick is a no-op.
 */
export async function runSchedulerTick(ctx: AppContext, jobs: JobScheduler, scheduledAt: Date, cron = "manual") {
  const radar = await runFastRadarTick(ctx);
  const liveEvents = await getActiveLiveEvents(ctx.db);
  const action = planScheduledAction(scheduledAt, liveEvents.length > 0);
  const startedAt = scheduledAt.toISOString();

  let job: { id: string; started: boolean } | null = null;
  if (action === "edition") {
    job = await jobs.start("edition", { trigger: "cron", startedAt }, jobInstanceId("edition", scheduledAt));
  } else if (action === "refresh" || action === "live") {
    job = await jobs.start(
      "refresh",
      {
        eventIds: liveEvents.map((e) => e.id),
        reason: action === "live" ? "live_mode" : "mid_edition_refresh",
        startedAt,
      },
      jobInstanceId(action, scheduledAt)
    );
  }

  const summary = {
    event: "cron_tick",
    cron,
    scheduledAt: startedAt,
    action,
    liveEvents: liveEvents.length,
    workflow: job,
    ...radar,
  };
  console.log(JSON.stringify(summary));
  return summary;
}

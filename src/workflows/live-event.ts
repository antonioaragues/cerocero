import { WorkflowEntrypoint, WorkflowStep } from "cloudflare:workers";
import type { WorkflowEvent } from "cloudflare:workers";
import type { Env, LiveEventWorkflowParams } from "../types.ts";
import { getSourcesByTier } from "../sources/catalog.ts";
import { fetchSourceFeed } from "../sources/ingest.ts";
import {
  expireStaleLiveEvents,
  getSourceFetchHeaders,
  storeIngestedDocument,
  updateSourceFetchState,
} from "../db/repository.ts";

/**
 * Focused 3-5 minute Live / Critical Event Workflow (§7).
 * Re-polls only radar-tier official/agency/breaking sources for an active breaking event
 * and cools down automatically after 60-90 minutes without substantial updates.
 */
export class LiveEventWorkflow extends WorkflowEntrypoint<Env, LiveEventWorkflowParams> {
  async run(event: WorkflowEvent<LiveEventWorkflowParams>, step: WorkflowStep) {
    const { eventId, reason, startedAt } = event.payload;

    const radarCheck = await step.do("poll-radar-sources-for-live-event", async () => {
      const radarSources = getSourcesByTier("radar");
      let newlyStored = 0;

      const results = await Promise.all(
        radarSources.map(async (source) => {
          const prev = await getSourceFetchHeaders(this.env.DB, source.id);
          const fetched = await fetchSourceFeed(source, prev);
          await updateSourceFetchState(
            this.env.DB,
            source.id,
            fetched.etag,
            fetched.lastModified
          );
          return fetched;
        })
      );

      for (const res of results) {
        if (res.status !== "modified") continue;
        for (const item of res.items.slice(0, 5)) {
          const stored = await storeIngestedDocument(this.env, res.source, item);
          if (stored.inserted) {
            newlyStored += 1;
          }
        }
      }

      return {
        radarSourcesChecked: radarSources.length,
        newlyStored,
      };
    });

    const cooldown = await step.do("evaluate-live-cooldown", async () => {
      const expired = await expireStaleLiveEvents(this.env.DB);
      return { expired };
    });

    return {
      ok: true,
      eventId,
      reason,
      startedAt,
      radarCheck,
      cooldown,
    };
  }
}

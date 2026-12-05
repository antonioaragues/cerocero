import { WorkflowEntrypoint, WorkflowStep } from "cloudflare:workers";
import type { WorkflowEvent } from "cloudflare:workers";
import type { LiveEventWorkflowParams } from "../../types.ts";
import type { Env } from "./env.ts";
import { createCloudflareContext } from "./context.ts";
import { getSourcesByTier } from "../../sources/catalog.ts";
import { expireStaleLiveEvents } from "../../db/repository.ts";
import { planClusters } from "../../pipeline/cluster.ts";
import { extractAndPersistClusters } from "../../pipeline/extract.ts";
import { draftEvents } from "../../pipeline/draft.ts";
import { publishCurrentEdition } from "../../pipeline/publish.ts";

const RETRY = {
  retries: { limit: 2, delay: "5 seconds", backoff: "exponential" },
  timeout: "6 minutes",
} as const;

/** Radar documents fetched within this window are considered by a focused update. */
const LOOKBACK_MINUTES = 20;

/**
 * Focused update (§7 «En vivo / Crítico» and mid-edition refresh).
 *
 * The 3-minute radar tick has already downloaded the fast sources (agencies, official alerts,
 * radio/TV). This workflow processes only those fresh radar documents: it clusters them against
 * the active events, extracts and verifies claims, redrafts only what changed and republishes the
 * edition. When nothing new arrived it costs zero LLM calls.
 */
export class LiveEventWorkflow extends WorkflowEntrypoint<Env, LiveEventWorkflowParams> {
  async run(event: WorkflowEvent<LiveEventWorkflowParams>, step: WorkflowStep) {
    const ctx = createCloudflareContext(this.env);
    const { reason, startedAt, eventIds } = event.payload;

    const clustered = await step.do("cluster-fresh-radar-documents", RETRY, async () =>
      planClusters(ctx, {
        sourceIds: getSourcesByTier("radar").map((s) => s.id),
        fetchedSinceIso: new Date(Date.now() - LOOKBACK_MINUTES * 60 * 1000).toISOString(),
        docLimit: 30,
        maxPerSource: 5,
        maxClusters: 6,
        docsPerCluster: 3,
      })
    );

    const extracted = await step.do("extract-and-persist", RETRY, async () =>
      extractAndPersistClusters(ctx, clustered.plannedClusters, { maxDrafts: 6 })
    );

    const drafted = await step.do("draft-changed-events", RETRY, async () =>
      draftEvents(
        ctx,
        extracted.eventsNeedingDraft.map((e) => e.eventId)
      )
    );

    const cooldown = await step.do("evaluate-live-cooldown", async () => ({
      expired: await expireStaleLiveEvents(ctx.db),
    }));

    // Republish only when something actually changed for the reader
    const changed = drafted.draftedCount > 0 || cooldown.expired > 0;
    const publication = changed
      ? await step.do("publish-edition-snapshot", RETRY, async () =>
          publishCurrentEdition(ctx, { refreshLongGap: false, startedAtIso: startedAt })
        )
      : { mode: "unchanged" as const, editionId: null };

    return {
      ok: true,
      reason,
      startedAt,
      liveEventIds: eventIds,
      clustered: {
        plannedClusters: clustered.plannedClusters.length,
        documentsConsidered: clustered.documentsConsidered,
        skippedReason: clustered.skippedReason,
      },
      extracted: {
        docsExtracted: extracted.docsExtracted,
        verifiedClaimsCount: extracted.verifiedClaimsCount,
        liveModeActivated: extracted.liveModeActivated,
      },
      drafted,
      cooldown,
      publication,
    };
  }
}

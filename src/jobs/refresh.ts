import type { RefreshJobParams } from "../types.ts";
import type { AppContext } from "../ports/context.ts";
import type { StepRunner } from "../ports/jobs.ts";
import { getSourcesByTier } from "../sources/catalog.ts";
import { expireStaleLiveEvents } from "../db/repository.ts";
import { planClusters } from "../pipeline/cluster.ts";
import { extractAndPersistClusters, mergeExtractionSummaries, type ExtractionSummary } from "../pipeline/extract.ts";
import { draftEvents } from "../pipeline/draft.ts";
import { publishCurrentEdition } from "../pipeline/publish.ts";
import { RETRY } from "./edition.ts";

/** Radar documents fetched within this window are considered by a focused update. */
const LOOKBACK_MINUTES = 20;

/**
 * Focused update (§7 «En vivo / Crítico» and mid-edition refresh).
 *
 * The 3-minute radar tick has already downloaded the fast sources (agencies, official alerts,
 * radio/TV). This job processes only those fresh radar documents: it clusters them against
 * the active events, extracts and verifies claims, redrafts only what changed and republishes the
 * edition. When nothing new arrived it costs zero LLM calls.
 */
export async function runRefreshJob(ctx: AppContext, params: RefreshJobParams, step: StepRunner) {
  const { reason, startedAt, eventIds } = params;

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

  const extractedBatches: ExtractionSummary[] = [];
  for (let i = 0; i < clustered.plannedClusters.length; i += 3) {
    const batch = clustered.plannedClusters.slice(i, i + 3);
    extractedBatches.push(
      await step.do(`extract-clusters-${i / 3 + 1}`, RETRY, async () => extractAndPersistClusters(ctx, batch, { maxDrafts: 6 }))
    );
  }
  const extracted = mergeExtractionSummaries(extractedBatches, 6);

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

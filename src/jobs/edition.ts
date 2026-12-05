import type { EditionJobParams } from "../types.ts";
import type { AppContext } from "../ports/context.ts";
import type { StepOptions, StepRunner } from "../ports/jobs.ts";
import { SOURCE_CATALOG } from "../sources/catalog.ts";
import { retireStaleDocuments, seedSourceCatalog, selectEventsToDraft } from "../db/repository.ts";
import { ingestSources, mergeIngestSummaries, type IngestSummary } from "../pipeline/ingest.ts";
import { planClusters } from "../pipeline/cluster.ts";
import { extractAndPersistClusters, mergeExtractionSummaries, type ExtractionSummary } from "../pipeline/extract.ts";
import { draftEvents } from "../pipeline/draft.ts";
import { publishCurrentEdition } from "../pipeline/publish.ts";

/** Retry policy for steps that touch the network or the LLM. */
export const RETRY: StepOptions = { retries: 2, timeoutMs: 6 * 60 * 1000 };

/** Maximum events drafted per edition (new or changed first, then any undrafted backlog). */
const MAX_DRAFTS_PER_EDITION = 24;

/** Feeds ingested per step: keeps each one well under per-invocation limits as the catalog grows. */
const INGEST_CHUNK_SIZE = 10;

/**
 * Clusters extracted per step (about 4 documents each, plus their reconciliation). Small steps stay
 * far below the step timeout even with slower models, and a retry only repeats its own batch.
 */
export const EXTRACT_CLUSTERS_PER_STEP = 4;

/**
 * Standard edition (§7, every 30 min), as named steps:
 * 1. Seed source catalog and retire stale documents
 * 2. Conditional ingestion of every source (ETag / If-Modified-Since)
 * 3. Batch clustering into concrete events (one fast LLM call + semantic candidates)
 * 4. Verbatim claim extraction + deterministic verification and rules engine
 * 5. Conditional drafting only for events with substantial updates (plus undrafted backlog)
 * 6. Snapshot publication
 */
export async function runEditionJob(ctx: AppContext, params: EditionJobParams, step: StepRunner) {
  const startedAt = params.startedAt || new Date().toISOString();

  const prepared = await step.do("seed-sources", async () => {
    await seedSourceCatalog(ctx.db);
    const retired = await retireStaleDocuments(ctx.db);
    return { totalSources: SOURCE_CATALOG.length, staleDocumentsRetired: retired };
  });

  const ingestedChunks: IngestSummary[] = [];
  for (let i = 0; i < SOURCE_CATALOG.length; i += INGEST_CHUNK_SIZE) {
    const chunk = SOURCE_CATALOG.slice(i, i + INGEST_CHUNK_SIZE);
    ingestedChunks.push(
      await step.do(`ingest-feeds-${i / INGEST_CHUNK_SIZE + 1}`, RETRY, async () =>
        ingestSources(ctx, chunk, { itemsPerFeed: 8 })
      )
    );
  }
  const ingested = mergeIngestSummaries(ingestedChunks);

  const clustered = await step.do("batch-cluster-documents", RETRY, async () =>
    planClusters(ctx, { docLimit: 140, maxPerSource: 5, maxClusters: 26, docsPerCluster: 4 })
  );

  const extractedBatches: ExtractionSummary[] = [];
  for (let i = 0; i < clustered.plannedClusters.length; i += EXTRACT_CLUSTERS_PER_STEP) {
    const batch = clustered.plannedClusters.slice(i, i + EXTRACT_CLUSTERS_PER_STEP);
    extractedBatches.push(
      await step.do(`extract-clusters-${i / EXTRACT_CLUSTERS_PER_STEP + 1}`, RETRY, async () =>
        extractAndPersistClusters(ctx, batch, { maxDrafts: MAX_DRAFTS_PER_EDITION })
      )
    );
  }
  const extracted = mergeExtractionSummaries(extractedBatches, MAX_DRAFTS_PER_EDITION);

  const drafted = await step.do("draft-changed-events", RETRY, async () => {
    const ids = await selectEventsToDraft(
      ctx.db,
      extracted.eventsNeedingDraft.map((e) => e.eventId),
      MAX_DRAFTS_PER_EDITION
    );
    return draftEvents(ctx, ids);
  });

  const publication = await step.do("publish-edition-snapshot", RETRY, async () =>
    publishCurrentEdition(ctx, { refreshLongGap: true, startedAtIso: startedAt })
  );

  return {
    ok: true,
    trigger: params.trigger,
    startedAt,
    prepared,
    ingested,
    clustered: {
      plannedClusters: clustered.plannedClusters.length,
      totalClustersFound: clustered.totalClustersFound,
      documentsConsidered: clustered.documentsConsidered,
      discardedCount: clustered.discardedCount,
      skippedReason: clustered.skippedReason,
    },
    extracted: {
      clustersProcessed: extracted.clustersProcessed,
      docsExtracted: extracted.docsExtracted,
      extractionErrors: extracted.extractionErrors,
      verifiedClaimsCount: extracted.verifiedClaimsCount,
      discardedClaimsCount: extracted.discardedClaimsCount,
      liveModeActivated: extracted.liveModeActivated,
    },
    drafted,
    publication,
  };
}

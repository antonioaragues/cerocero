import { WorkflowEntrypoint, WorkflowStep } from "cloudflare:workers";
import type { WorkflowEvent } from "cloudflare:workers";
import type { EditionWorkflowParams } from "../../types.ts";
import type { Env } from "./env.ts";
import { createCloudflareContext } from "./context.ts";
import { SOURCE_CATALOG } from "../../sources/catalog.ts";
import { retireStaleDocuments, seedSourceCatalog, selectEventsToDraft } from "../../db/repository.ts";
import { ingestSources, mergeIngestSummaries, type IngestSummary } from "../../pipeline/ingest.ts";
import { planClusters } from "../../pipeline/cluster.ts";
import { extractAndPersistClusters } from "../../pipeline/extract.ts";
import { draftEvents } from "../../pipeline/draft.ts";
import { publishCurrentEdition } from "../../pipeline/publish.ts";

const RETRY = {
  retries: { limit: 2, delay: "5 seconds", backoff: "exponential" },
  timeout: "6 minutes",
} as const;

/** Maximum events drafted per edition (new or changed first, then any undrafted backlog). */
const MAX_DRAFTS_PER_EDITION = 24;

/** Feeds ingested per workflow step. */
const INGEST_CHUNK_SIZE = 10;

/**
 * Standard edition (§7, every 30 min) as a durable Cloudflare Workflow:
 * 1. Seed source catalog and retire stale documents
 * 2. Conditional ingestion of every source (ETag / If-Modified-Since) -> R2 + D1
 * 3. Batch clustering into concrete events (one fast LLM call + semantic candidates)
 * 4. Verbatim claim extraction + deterministic verification and rules engine
 * 5. Conditional drafting only for events with substantial updates (plus undrafted backlog)
 * 6. Snapshot publication to KV + R2
 */
export class EditionWorkflow extends WorkflowEntrypoint<Env, EditionWorkflowParams> {
  async run(event: WorkflowEvent<EditionWorkflowParams>, step: WorkflowStep) {
    const ctx = createCloudflareContext(this.env);
    const startedAt = event.payload.startedAt || new Date().toISOString();

    const prepared = await step.do("seed-sources", async () => {
      await seedSourceCatalog(ctx.db);
      const retired = await retireStaleDocuments(ctx.db);
      return { totalSources: SOURCE_CATALOG.length, staleDocumentsRetired: retired };
    });

    // Each step is its own invocation: splitting ingestion keeps every one well under the
    // per-invocation subrequest limit (feed fetches + R2 writes + D1 queries) as the catalog grows.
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

    const extracted = await step.do("extract-and-persist-clusters", RETRY, async () =>
      extractAndPersistClusters(ctx, clustered.plannedClusters, { maxDrafts: MAX_DRAFTS_PER_EDITION })
    );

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
      trigger: event.payload.trigger,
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
}

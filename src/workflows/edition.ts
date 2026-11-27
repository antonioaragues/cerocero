import { WorkflowEntrypoint, WorkflowStep } from "cloudflare:workers";
import type { WorkflowEvent } from "cloudflare:workers";
import type { EditionWorkflowParams, Env } from "../types.ts";
import { SOURCE_CATALOG } from "../sources/catalog.ts";
import { retireStaleDocuments, seedSourceCatalog, selectEventsToDraft } from "../db/repository.ts";
import { ingestSources } from "../pipeline/ingest.ts";
import { planClusters } from "../pipeline/cluster.ts";
import { extractAndPersistClusters } from "../pipeline/extract.ts";
import { draftEvents } from "../pipeline/draft.ts";
import { publishCurrentEdition } from "../pipeline/publish.ts";

const RETRY = {
  retries: { limit: 2, delay: "5 seconds", backoff: "exponential" },
  timeout: "6 minutes",
} as const;

/** Maximum events drafted per edition (new or changed first, then any undrafted backlog). */
const MAX_DRAFTS_PER_EDITION = 20;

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
    const startedAt = event.payload.startedAt || new Date().toISOString();

    const prepared = await step.do("seed-sources", async () => {
      await seedSourceCatalog(this.env.DB);
      const retired = await retireStaleDocuments(this.env.DB);
      return { totalSources: SOURCE_CATALOG.length, staleDocumentsRetired: retired };
    });

    const ingested = await step.do("ingest-feeds", RETRY, async () =>
      ingestSources(this.env, SOURCE_CATALOG, { itemsPerFeed: 10 })
    );

    const clustered = await step.do("batch-cluster-documents", RETRY, async () =>
      planClusters(this.env, { docLimit: 120, maxPerSource: 6, maxClusters: 22, docsPerCluster: 4 })
    );

    const extracted = await step.do("extract-and-persist-clusters", RETRY, async () =>
      extractAndPersistClusters(this.env, clustered.plannedClusters, { maxDrafts: MAX_DRAFTS_PER_EDITION })
    );

    const drafted = await step.do("draft-changed-events", RETRY, async () => {
      const ids = await selectEventsToDraft(
        this.env.DB,
        extracted.eventsNeedingDraft.map((e) => e.eventId),
        MAX_DRAFTS_PER_EDITION
      );
      return draftEvents(this.env, ids);
    });

    const publication = await step.do("publish-edition-snapshot", RETRY, async () =>
      publishCurrentEdition(this.env, { refreshLongGap: true, startedAtIso: startedAt })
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

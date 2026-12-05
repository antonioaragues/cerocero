import type { AppContext } from "../ports/context.ts";
import type { ParsedFeedItem, SourceConfig } from "../types.ts";
import { fetchSourceFeed } from "../sources/ingest.ts";
import {
  documentFreshnessCutoffIso,
  getSourceFetchHeaders,
  storeIngestedDocument,
  updateSourceFetchState,
} from "../db/repository.ts";

export interface IngestSummary {
  sourcesChecked: number;
  newDocumentsCount: number;
  modifiedFeeds: number;
  failedFeeds: number;
  failedSources: string[];
  staleItemsSkipped: number;
}

/** Feed items older than the freshness window are not current news (§2) and are never stored. */
export function filterFreshItems(items: ParsedFeedItem[], cutoffIso: string): ParsedFeedItem[] {
  const cutoffMs = Date.parse(cutoffIso);
  return items.filter((item) => {
    const publishedMs = Date.parse(item.publishedAt);
    return Number.isNaN(publishedMs) || publishedMs >= cutoffMs;
  });
}

/**
 * Pipeline stage 1 (§7): conditional download (ETag / If-Modified-Since) of the given sources,
 * storing new documents in R2 + D1 and recording per-source health.
 */
export async function ingestSources(
  ctx: AppContext,
  sources: SourceConfig[],
  options: { itemsPerFeed?: number; concurrency?: number } = {}
): Promise<IngestSummary> {
  const itemsPerFeed = options.itemsPerFeed ?? 10;
  const concurrency = options.concurrency ?? 6;
  const cutoffIso = documentFreshnessCutoffIso();

  const summary: IngestSummary = {
    sourcesChecked: sources.length,
    newDocumentsCount: 0,
    modifiedFeeds: 0,
    failedFeeds: 0,
    failedSources: [],
    staleItemsSkipped: 0,
  };

  for (let i = 0; i < sources.length; i += concurrency) {
    const batch = sources.slice(i, i + concurrency);
    const results = await Promise.all(
      batch.map(async (source) => {
        const prev = await getSourceFetchHeaders(ctx.db, source.id);
        const fetched = await fetchSourceFeed(source, prev);
        await updateSourceFetchState(ctx.db, source.id, fetched.etag, fetched.lastModified, {
          ok: fetched.status !== "error",
          error: fetched.error,
        });
        return fetched;
      })
    );

    for (const res of results) {
      if (res.status === "error") {
        summary.failedFeeds += 1;
        summary.failedSources.push(res.source.id);
        continue;
      }
      if (res.status !== "modified") continue;
      summary.modifiedFeeds += 1;

      const fresh = filterFreshItems(res.items, cutoffIso);
      summary.staleItemsSkipped += res.items.length - fresh.length;

      for (const item of fresh.slice(0, itemsPerFeed)) {
        const stored = await storeIngestedDocument(ctx, res.source, item);
        if (stored.inserted) summary.newDocumentsCount += 1;
      }
    }
  }

  return summary;
}

export function mergeIngestSummaries(parts: IngestSummary[]): IngestSummary {
  return parts.reduce<IngestSummary>(
    (acc, p) => ({
      sourcesChecked: acc.sourcesChecked + p.sourcesChecked,
      newDocumentsCount: acc.newDocumentsCount + p.newDocumentsCount,
      modifiedFeeds: acc.modifiedFeeds + p.modifiedFeeds,
      failedFeeds: acc.failedFeeds + p.failedFeeds,
      failedSources: [...acc.failedSources, ...p.failedSources],
      staleItemsSkipped: acc.staleItemsSkipped + p.staleItemsSkipped,
    }),
    { sourcesChecked: 0, newDocumentsCount: 0, modifiedFeeds: 0, failedFeeds: 0, failedSources: [], staleItemsSkipped: 0 }
  );
}

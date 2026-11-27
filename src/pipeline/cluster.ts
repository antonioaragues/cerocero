import { SECTION_SLUGS, type Env, type SectionSlug } from "../types.ts";
import { isNonNewsNoise, isOutOfScopeUrl } from "../sources/rss.ts";
import { outletOf } from "../sources/catalog.ts";
import {
  getActiveEventsByIds,
  getRecentActiveEvents,
  getUnprocessedDocuments,
  markDocumentsProcessed,
  type UnprocessedDocumentRow,
} from "../db/repository.ts";
import { callOpenRouterJson, isOpenRouterConfigured } from "../llm/openrouter.ts";
import {
  BATCH_CLUSTER_JSON_SCHEMA,
  BATCH_CLUSTERING_SYSTEM_PROMPT,
  BatchClusterSchema,
} from "../llm/prompts.ts";
import { findCandidateEventsForTexts } from "../llm/embeddings.ts";
import { tokenizeSignificant } from "../verification/clustering.ts";

/**
 * Deterministic safety net against duplicate events: the clustering model sometimes opens a new
 * event for a story that already exists. Same section and at least 3 shared significant words
 * covering 60% of the shorter title → reuse the existing event (§3.3 fusión).
 */
export function matchExistingEvent(
  topicTitle: string,
  section: SectionSlug,
  activeEvents: Array<{ id: string; headline: string; section: SectionSlug }>
): string | null {
  const topic = tokenizeSignificant(topicTitle);
  let best: { id: string; score: number } | null = null;
  for (const ev of activeEvents) {
    if (ev.section !== section) continue;
    const headline = tokenizeSignificant(ev.headline);
    let shared = 0;
    for (const t of topic) if (headline.has(t)) shared += 1;
    const containment = shared / Math.max(1, Math.min(topic.size, headline.size));
    if (shared >= 3 && containment >= 0.6 && (!best || containment > best.score)) {
      best = { id: ev.id, score: containment };
    }
  }
  return best?.id ?? null;
}

export interface PlannedCluster {
  clusterId: string;
  existingEventId: string | null;
  relatedEventId: string | null;
  section: SectionSlug;
  topicTitleEs: string;
  priority: "alta" | "media" | "baja";
  /** Diverse documents selected for full verbatim claim extraction */
  docsToExtract: UnprocessedDocumentRow[];
  /** All document IDs belonging to this cluster (marked processed after the cluster completes) */
  allDocIds: string[];
  distinctSourcesCount: number;
}

export interface ClusterPlan {
  plannedClusters: PlannedCluster[];
  discardedCount: number;
  totalClustersFound: number;
  documentsConsidered: number;
  skippedReason?: string;
}

export interface ClusterOptions {
  docLimit?: number;
  maxPerSource?: number;
  maxClusters?: number;
  docsPerCluster?: number;
  /** Restrict to documents from these sources (live mode uses radar-tier sources) */
  sourceIds?: string[];
  /** Restrict to documents fetched after this instant (live mode) */
  fetchedSinceIso?: string;
}

export function selectDiverseDocsForCluster(
  docs: UnprocessedDocumentRow[],
  maxDocs = 4
): UnprocessedDocumentRow[] {
  // Prioritize: Level A official sources first, then distinct non-wire outlets, then the rest
  const scoreOf = (d: UnprocessedDocumentRow) =>
    (d.default_level === "A" ? 3 : 0) + (d.detected_origin ? 0 : 2) + (d.image_url ? 1 : 0);
  const sorted = [...docs].sort((a, b) => scoreOf(b) - scoreOf(a));

  const picked: UnprocessedDocumentRow[] = [];
  const seenOutlets = new Set<string>();
  for (const doc of sorted) {
    if (picked.length >= maxDocs) break;
    const outlet = outletOf(doc.source_id);
    if (!seenOutlets.has(outlet)) {
      seenOutlets.add(outlet);
      picked.push(doc);
    }
  }
  return picked;
}

/**
 * Deterministic cluster ranking: independent coverage first, then editorial priority and the
 * presence of a competent official source. Low-priority stories told by a single source are
 * not worth extraction tokens and are retired so they are not re-clustered every run.
 */
/** Sections whose low-priority single-source stories are retired instead of extracted. */
const HARD_NEWS_SECTIONS = new Set<SectionSlug>(["nacional", "internacional"]);

/** Clusters guaranteed per section in every edition, so no section is left empty. */
export const PER_SECTION_GUARANTEE = 3;

export function rankClusters(
  clusters: Array<Omit<PlannedCluster, "docsToExtract"> & { docs: UnprocessedDocumentRow[] }>,
  maxClusters: number,
  docsPerCluster: number
): { selected: PlannedCluster[]; retiredDocIds: string[] } {
  const retiredDocIds: string[] = [];
  const scored: Array<PlannedCluster & { rankScore: number }> = [];

  for (const c of clusters) {
    const hasLevelA = c.docs.some((d) => d.default_level === "A");
    // Hard-news sections: a low-priority single-source story is not worth extraction tokens.
    // Thematic sections (tecnología, ciencia, cultura...) live on such stories, so they are kept.
    if (
      c.priority === "baja" &&
      c.distinctSourcesCount <= 1 &&
      !c.existingEventId &&
      HARD_NEWS_SECTIONS.has(c.section)
    ) {
      retiredDocIds.push(...c.allDocIds);
      continue;
    }
    const priorityPts = c.priority === "alta" ? 30 : c.priority === "media" ? 14 : 2;
    scored.push({
      clusterId: c.clusterId,
      existingEventId: c.existingEventId,
      relatedEventId: c.relatedEventId,
      section: c.section,
      topicTitleEs: c.topicTitleEs,
      priority: c.priority,
      docsToExtract: selectDiverseDocsForCluster(c.docs, docsPerCluster),
      allDocIds: c.allDocIds,
      distinctSourcesCount: c.distinctSourcesCount,
      rankScore: Math.min(c.distinctSourcesCount, 8) * 9 + priorityPts + (hasLevelA ? 10 : 0),
    });
  }

  scored.sort((a, b) => b.rankScore - a.rankScore);

  // Guarantee every section gets its strongest stories before filling by global rank
  const selected: PlannedCluster[] = [];
  const selectedIds = new Set<string>();
  // Round-robin: the best cluster of every section, then the second best, up to the guarantee
  for (let round = 0; round < PER_SECTION_GUARANTEE; round += 1) {
    for (const sec of SECTION_SLUGS) {
      const item = scored.filter((c) => c.section === sec)[round];
      if (!item || selected.length >= maxClusters) continue;
      selectedIds.add(item.clusterId);
      selected.push(item);
    }
  }
  for (const item of scored) {
    if (selected.length >= maxClusters) break;
    if (!selectedIds.has(item.clusterId)) {
      selectedIds.add(item.clusterId);
      selected.push(item);
    }
  }

  return {
    selected: selected.map((c) => {
      const { rankScore: _rank, ...rest } = c as PlannedCluster & { rankScore?: number };
      return rest;
    }),
    retiredDocIds,
  };
}

/**
 * Pipeline stages 2 & 5 (§7): one fast LLM call groups a source-balanced batch of new documents
 * into concrete events, matching them against active events (and, in production, against the
 * semantically closest events found in Vectorize).
 */
export async function planClusters(env: Env, options: ClusterOptions = {}): Promise<ClusterPlan> {
  const empty: ClusterPlan = {
    plannedClusters: [],
    discardedCount: 0,
    totalClustersFound: 0,
    documentsConsidered: 0,
  };

  if (!isOpenRouterConfigured(env)) {
    return { ...empty, skippedReason: "OPENROUTER_API_KEY not configured" };
  }

  const rawDocs = await getUnprocessedDocuments(
    env.DB,
    options.docLimit ?? 75,
    options.maxPerSource ?? 5,
    { sourceIds: options.sourceIds, fetchedSinceIso: options.fetchedSinceIso }
  );
  if (rawDocs.length === 0) return empty;

  // Deterministically drop obvious noise still sitting in D1
  const cleanDocs: UnprocessedDocumentRow[] = [];
  const noiseIds: string[] = [];
  for (const doc of rawDocs) {
    if (isNonNewsNoise(doc.title, doc.summary ?? "") || isOutOfScopeUrl(doc.url)) noiseIds.push(doc.id);
    else cleanDocs.push(doc);
  }
  await markDocumentsProcessed(env.DB, noiseIds);
  if (cleanDocs.length === 0) {
    return { ...empty, discardedCount: noiseIds.length, documentsConsidered: rawDocs.length };
  }

  const recentEvents = await getRecentActiveEvents(env.DB, 3);
  const semanticIds = await findCandidateEventsForTexts(
    env,
    cleanDocs.map((d) => `${d.title}. ${(d.summary ?? "").slice(0, 300)}`)
  );
  const shownIds = new Set(recentEvents.slice(0, 35).map((e) => e.id));
  const extraEvents = await getActiveEventsByIds(
    env.DB,
    semanticIds.filter((id) => !shownIds.has(id)).slice(0, 20)
  );
  const activeEvents = [...recentEvents.slice(0, 35), ...extraEvents];
  const activeIds = new Set(activeEvents.map((e) => e.id));

  const activeBlock =
    activeEvents.length > 0
      ? activeEvents.map((e) => `- ID: ${e.id} | ${e.section} | ${e.headline}`).join("\n")
      : "(Ninguno todavía)";

  const docsBlock = cleanDocs
    .map(
      (d, idx) =>
        `[${idx}] (${d.source_name}, ${d.language}, nivel ${d.default_level}) ${d.title} — ${(
          d.summary ?? ""
        ).slice(0, 180)}`
    )
    .join("\n");

  const batchRes = await callOpenRouterJson({
    env,
    task: "extraction",
    systemPrompt: BATCH_CLUSTERING_SYSTEM_PROMPT,
    userPrompt: `Acontecimientos activos (últimos 3 días):\n${activeBlock}\n\nDocumentos nuevos (${cleanDocs.length}):\n${docsBlock}`,
    schemaName: "batch_clusters",
    jsonSchema: BATCH_CLUSTER_JSON_SCHEMA,
    zodSchema: BatchClusterSchema,
  });

  const discardedDocIds = batchRes.data.discardedIndices
    .map((idx) => cleanDocs[idx]?.id)
    .filter((id): id is string => Boolean(id));
  await markDocumentsProcessed(env.DB, discardedDocIds);

  const seenDocIdx = new Set<number>();
  const clusters = batchRes.data.clusters
    .map((c) => {
      // Each document belongs to exactly one cluster even if the model repeats an index
      const docs = c.documentIndices
        .filter((idx) => {
          if (seenDocIdx.has(idx)) return false;
          seenDocIdx.add(idx);
          return true;
        })
        .map((idx) => cleanDocs[idx])
        .filter((d): d is UnprocessedDocumentRow => Boolean(d))
        // Workflow step outputs are size-limited: the full text lives in R2, keep only a preview
        .map((d) => ({ ...d, summary: d.summary ? d.summary.slice(0, 500) : d.summary }));
      return {
        clusterId: c.clusterId,
        existingEventId:
          c.existingEventId && activeIds.has(c.existingEventId)
            ? c.existingEventId
            : matchExistingEvent(c.topicTitleEs, c.section, activeEvents),
        relatedEventId: c.relatedEventId && activeIds.has(c.relatedEventId) ? c.relatedEventId : null,
        section: c.section,
        topicTitleEs: c.topicTitleEs,
        priority: c.priority,
        docs,
        allDocIds: docs.map((d) => d.id),
        distinctSourcesCount: new Set(docs.map((d) => outletOf(d.source_id))).size,
      };
    })
    .filter((c) => c.docs.length > 0);

  const { selected, retiredDocIds } = rankClusters(
    clusters,
    options.maxClusters ?? 16,
    options.docsPerCluster ?? 4
  );
  await markDocumentsProcessed(env.DB, retiredDocIds);

  return {
    plannedClusters: selected,
    discardedCount: noiseIds.length + discardedDocIds.length + retiredDocIds.length,
    totalClustersFound: clusters.length,
    documentsConsidered: rawDocs.length,
  };
}

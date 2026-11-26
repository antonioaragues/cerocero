import { WorkflowEntrypoint, WorkflowStep } from "cloudflare:workers";
import type { WorkflowEvent } from "cloudflare:workers";
import type { EditionSnapshot, EditionWorkflowParams, Env, SectionSlug } from "../types.ts";
import { SOURCE_CATALOG } from "../sources/catalog.ts";
import { fetchSourceFeed } from "../sources/ingest.ts";
import { isNonNewsNoise } from "../sources/rss.ts";
import {
  applyDraftedEventCopy,
  buildEditionSnapshotFromD1,
  getEventDraftContext,
  getRecentActiveEvents,
  getSourceFetchHeaders,
  getUnprocessedDocuments,
  persistExtractedDocumentIntoEvent,
  publishEditionSnapshot,
  seedSourceCatalog,
  storeIngestedDocument,
  updateSourceFetchState,
  type UnprocessedDocumentRow,
  type VerifiedExtractedClaim,
} from "../db/repository.ts";
import { callOpenRouterJson, isOpenRouterConfigured } from "../llm/openrouter.ts";
import {
  BATCH_CLUSTER_JSON_SCHEMA,
  BATCH_CLUSTERING_SYSTEM_PROMPT,
  BatchClusterSchema,
  DRAFT_STORY_JSON_SCHEMA,
  DRAFTING_SYSTEM_PROMPT,
  DraftStorySchema,
  EXTRACTED_CLAIMS_JSON_SCHEMA,
  EXTRACTION_SYSTEM_PROMPT,
  ExtractedClaimsSchema,
  LONG_GAP_SUMMARY_JSON_SCHEMA,
  LONG_GAP_SUMMARY_PROMPT,
  LongGapSummarySchema,
} from "../llm/prompts.ts";
import { generateEmbedding, upsertEventEmbedding } from "../llm/embeddings.ts";
import { verifyLiteralQuote } from "../verification/literal.ts";
import { DEMO_EDITION_SNAPSHOT } from "../demo-edition.ts";

interface PlannedCluster {
  clusterId: string;
  existingEventId: string | null;
  relatedEventId: string | null;
  section: SectionSlug;
  topicTitleEs: string;
  priority: "alta" | "media" | "baja";
  /** Diverse documents selected for full verbatim claim extraction (up to 4 per cluster) */
  docsToExtract: UnprocessedDocumentRow[];
  /** All document IDs belonging to this cluster (marked processed after cluster completes) */
  allDocIds: string[];
  distinctSourcesCount: number;
}

function selectDiverseDocsForCluster(
  docs: UnprocessedDocumentRow[],
  maxDocs = 4
): UnprocessedDocumentRow[] {
  // Prioritize: Level A official sources first, then distinct non-wire Level B outlets, then rest
  const sorted = [...docs].sort((a, b) => {
    const scoreA = (a.default_level === "A" ? 3 : 0) + (a.detected_origin ? 0 : 2) + (a.image_url ? 1 : 0);
    const scoreB = (b.default_level === "A" ? 3 : 0) + (b.detected_origin ? 0 : 2) + (b.image_url ? 1 : 0);
    return scoreB - scoreA;
  });

  const picked: UnprocessedDocumentRow[] = [];
  const seenSources = new Set<string>();

  for (const doc of sorted) {
    if (picked.length >= maxDocs) break;
    if (!seenSources.has(doc.source_id)) {
      seenSources.add(doc.source_id);
      picked.push(doc);
    }
  }

  return picked;
}

/**
 * End-to-end Cluster-First durable edition pipeline (§7 & §8) on Cloudflare Workflows:
 * 1. Seed source catalog
 * 2. Conditional RSS/Atom ingestion (up to 10 items/feed, noise filtered) -> R2 + D1
 * 3. Global Batch Clustering (1 fast Gemini Flash call across up to 80 source-balanced docs)
 * 4. Parallel multi-source verbatim claim extraction + deterministic §1.3 & §3.1-3.5 rules
 * 5. Parallel conditional drafting with Sonnet 5.5 ONLY for new/substantially updated events
 * 6. Dynamic EditionSnapshot publication from D1 -> KV + R2
 */
export class EditionWorkflow extends WorkflowEntrypoint<Env, EditionWorkflowParams> {
  async run(event: WorkflowEvent<EditionWorkflowParams>, step: WorkflowStep) {
    const startedAt = event.payload.startedAt || new Date().toISOString();

    await step.do("seed-sources", async () => {
      await seedSourceCatalog(this.env.DB);
      return { totalSources: SOURCE_CATALOG.length };
    });

    // Step 1 & 2: Conditional ingestion across all feeds (10 items per feed for broad coverage)
    const ingested = await step.do(
      "ingest-feeds",
      { retries: { limit: 2, delay: "5 seconds", backoff: "exponential" } },
      async () => {
        let newDocumentsCount = 0;
        let modifiedFeeds = 0;
        let failedFeeds = 0;

        const batchSize = 6;
        for (let i = 0; i < SOURCE_CATALOG.length; i += batchSize) {
          const batch = SOURCE_CATALOG.slice(i, i + batchSize);
          const results = await Promise.all(
            batch.map(async (source) => {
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
            if (res.status === "error") {
              failedFeeds += 1;
              continue;
            }
            if (res.status !== "modified") continue;
            modifiedFeeds += 1;

            for (const item of res.items.slice(0, 10)) {
              const stored = await storeIngestedDocument(this.env, res.source, item);
              if (stored.inserted) {
                newDocumentsCount += 1;
              }
            }
          }
        }

        return {
          newDocumentsCount,
          modifiedFeeds,
          failedFeeds,
        };
      }
    );

    // Step 3: Global Batch Clustering across a source-balanced slice of unprocessed docs
    const clustered = await step.do(
      "batch-cluster-documents",
      { retries: { limit: 2, delay: "5 seconds", backoff: "exponential" } },
      async () => {
        if (!isOpenRouterConfigured(this.env)) {
          return {
            plannedClusters: [] as PlannedCluster[],
            discardedCount: 0,
            skippedReason: "OPENROUTER_API_KEY not configured",
          };
        }

        const rawDocs = await getUnprocessedDocuments(this.env.DB, 75, 5);
        if (rawDocs.length === 0) {
          return {
            plannedClusters: [] as PlannedCluster[],
            discardedCount: 0,
          };
        }

        // Deterministically drop obvious noise still sitting in D1
        const cleanDocs: UnprocessedDocumentRow[] = [];
        const noiseIds: string[] = [];
        for (const doc of rawDocs) {
          if (isNonNewsNoise(doc.title, doc.summary ?? "")) {
            noiseIds.push(doc.id);
          } else {
            cleanDocs.push(doc);
          }
        }

        if (noiseIds.length > 0) {
          await this.env.DB.batch(
            noiseIds.map((id) => this.env.DB.prepare("UPDATE documents SET processed = 1 WHERE id = ?").bind(id))
          );
        }

        if (cleanDocs.length === 0) {
          return {
            plannedClusters: [] as PlannedCluster[],
            discardedCount: noiseIds.length,
          };
        }

        const activeEvents = await getRecentActiveEvents(this.env.DB, 3);
        const activeIds = new Set(activeEvents.map((e) => e.id));

        const activeBlock =
          activeEvents.length > 0
            ? activeEvents
                .slice(0, 35)
                .map((e) => `- ID: ${e.id} | ${e.section} | ${e.headline}`)
                .join("\n")
            : "(Ninguno todavía)";

        const docsBlock = cleanDocs
          .map(
            (d, idx) =>
              `[${idx}] (${d.source_name}, ${d.language}, nivel ${d.default_level}) ${d.title} — ${(
                d.summary ?? ""
              ).slice(0, 160)}`
          )
          .join("\n");

        const batchRes = await callOpenRouterJson({
          env: this.env,
          task: "extraction",
          systemPrompt: BATCH_CLUSTERING_SYSTEM_PROMPT,
          userPrompt: `Acontecimientos activos (últimos 3 días):\n${activeBlock}\n\nDocumentos nuevos (${cleanDocs.length}):\n${docsBlock}`,
          schemaName: "batch_clusters",
          jsonSchema: BATCH_CLUSTER_JSON_SCHEMA,
          zodSchema: BatchClusterSchema,
        });

        // Mark LLM-discarded noise documents as processed immediately
        const discardedDocIds = batchRes.data.discardedIndices
          .map((idx) => cleanDocs[idx]?.id)
          .filter((id): id is string => Boolean(id));

        if (discardedDocIds.length > 0) {
          await this.env.DB.batch(
            discardedDocIds.map((id) =>
              this.env.DB.prepare("UPDATE documents SET processed = 1 WHERE id = ?").bind(id)
            )
          );
        }

        // Build ranked cluster list with diverse source selection
        const rawClusters: Array<PlannedCluster & { rankScore: number }> = [];

        for (const c of batchRes.data.clusters) {
          const clusterDocs = c.documentIndices
            .map((idx) => cleanDocs[idx])
            .filter((d): d is UnprocessedDocumentRow => Boolean(d));

          if (clusterDocs.length === 0) continue;

          const distinctSources = new Set(clusterDocs.map((d) => d.source_id)).size;
          const hasLevelA = clusterDocs.some((d) => d.default_level === "A");
          const priorityPts = c.priority === "alta" ? 28 : c.priority === "media" ? 14 : 4;
          const rankScore = distinctSources * 22 + priorityPts + (hasLevelA ? 14 : 0);

          rawClusters.push({
            clusterId: c.clusterId,
            existingEventId:
              c.existingEventId && activeIds.has(c.existingEventId) ? c.existingEventId : null,
            relatedEventId:
              c.relatedEventId && activeIds.has(c.relatedEventId) ? c.relatedEventId : null,
            section: c.section,
            topicTitleEs: c.topicTitleEs,
            priority: c.priority,
            docsToExtract: selectDiverseDocsForCluster(clusterDocs, 4),
            allDocIds: clusterDocs.map((d) => d.id),
            distinctSourcesCount: distinctSources,
            rankScore,
          });
        }

        rawClusters.sort((a, b) => b.rankScore - a.rankScore);

        // Select top 16 clusters while ensuring balanced coverage across Nacional, Internacional, Economía
        const selected: PlannedCluster[] = [];
        const selectedIds = new Set<string>();

        for (const sec of ["nacional", "internacional", "economia"] as SectionSlug[]) {
          const topForSec = rawClusters.filter((c) => c.section === sec).slice(0, 3);
          for (const item of topForSec) {
            if (!selectedIds.has(item.clusterId)) {
              selectedIds.add(item.clusterId);
              selected.push(item);
            }
          }
        }

        for (const item of rawClusters) {
          if (selected.length >= 16) break;
          if (!selectedIds.has(item.clusterId)) {
            selectedIds.add(item.clusterId);
            selected.push(item);
          }
        }

        return {
          plannedClusters: selected,
          discardedCount: noiseIds.length + discardedDocIds.length,
          totalClustersFound: rawClusters.length,
        };
      }
    );

    // Step 4: Parallel multi-source extraction + deterministic verbatim verification + D1 persistence
    const extracted = await step.do(
      "extract-and-persist-clusters",
      { retries: { limit: 2, delay: "5 seconds", backoff: "exponential" } },
      async () => {
        if (!isOpenRouterConfigured(this.env) || clustered.plannedClusters.length === 0) {
          return {
            clustersProcessed: 0,
            docsExtracted: 0,
            verifiedClaimsCount: 0,
            discardedClaimsCount: 0,
            eventsNeedingDraft: [] as Array<{ eventId: string; importanceScore: number }>,
          };
        }

        // Flatten extraction jobs (doc + cluster metadata) and run LLM extraction in parallel batches of 6
        const jobs = clustered.plannedClusters.flatMap((cluster) =>
          cluster.docsToExtract.map((doc) => ({ cluster, doc }))
        );

        const extractionResults = new Map<
          string,
          {
            section: SectionSlug;
            topicHint: string;
            verifiedClaims: VerifiedExtractedClaim[];
            discardedInDoc: number;
            signals: {
              impacto: "alto" | "medio" | "bajo" | "ninguno";
              consecuencia: "alto" | "medio" | "bajo" | "ninguno";
              utilidadInmediata: "alto" | "medio" | "bajo" | "ninguno";
              isStatementOnlyControversy: boolean;
            };
          }
        >();

        const concurrency = 6;
        for (let i = 0; i < jobs.length; i += concurrency) {
          const slice = jobs.slice(i, i + concurrency);
          await Promise.all(
            slice.map(async ({ cluster, doc }) => {
              try {
                const rawObj = doc.r2_key ? await this.env.RAW_DOCS.get(doc.r2_key) : null;
                const rawText = rawObj
                  ? await rawObj.text()
                  : `${doc.title}. ${doc.summary ?? ""}`;

                const res = await callOpenRouterJson({
                  env: this.env,
                  task: "extraction",
                  systemPrompt: EXTRACTION_SYSTEM_PROMPT,
                  userPrompt: `Acontecimiento agrupado: ${cluster.topicTitleEs}\nFuente: ${
                    doc.source_name
                  } (tipo ${doc.source_kind}, nivel base ${doc.default_level}${
                    doc.detected_origin ? `, teletipo detectado: ${doc.detected_origin}` : ""
                  })\nURL: ${doc.url}\n\nTexto:\n${rawText.slice(0, 5500)}`,
                  schemaName: "extracted_claims",
                  jsonSchema: EXTRACTED_CLAIMS_JSON_SCHEMA,
                  zodSchema: ExtractedClaimsSchema,
                });

                const verifiedClaims: VerifiedExtractedClaim[] = [];
                let discardedInDoc = 0;

                for (const claim of res.data.claims) {
                  const check = verifyLiteralQuote(rawText, claim.literalQuote);
                  if (!check.verified) {
                    discardedInDoc += 1;
                    continue;
                  }
                  const effectiveLevel = doc.detected_origin ? "C" : claim.suggestedLevel;
                  const originKey = doc.detected_origin ?? `source:${doc.source_id}`;

                  verifiedClaims.push({
                    textEs: claim.textEs,
                    kind: claim.kind,
                    speaker: claim.speaker,
                    literalQuote: claim.literalQuote,
                    stance: claim.stance,
                    level: effectiveLevel,
                    isCompetent: claim.isCompetentPrimary && effectiveLevel === "A",
                    originKey,
                  });
                }

                extractionResults.set(doc.id, {
                  section: cluster.section,
                  topicHint: cluster.topicTitleEs,
                  verifiedClaims,
                  discardedInDoc,
                  signals: res.data.signals,
                });
              } catch (err) {
                console.error(
                  JSON.stringify({
                    event: "cluster_doc_extraction_error",
                    clusterId: cluster.clusterId,
                    documentId: doc.id,
                    sourceId: doc.source_id,
                    error: err instanceof Error ? err.message : String(err),
                  })
                );
              }
            })
          );
        }

        // Persist each cluster sequentially into its SINGLE eventId so multi-source evidence merges cleanly!
        let docsExtracted = 0;
        let verifiedClaimsCount = 0;
        let discardedClaimsCount = 0;
        const dirtyEvents = new Map<string, number>();

        for (const cluster of clustered.plannedClusters) {
          let currentEventId: string | null = cluster.existingEventId;

          for (const doc of cluster.docsToExtract) {
            const res = extractionResults.get(doc.id);
            if (!res) continue;

            docsExtracted += 1;
            verifiedClaimsCount += res.verifiedClaims.length;
            discardedClaimsCount += res.discardedInDoc;

            if (res.verifiedClaims.length === 0) continue;

            const decision: "mismo" | "relacionado" | "nuevo" = currentEventId
              ? "mismo"
              : cluster.relatedEventId
                ? "relacionado"
                : "nuevo";

            const matchedId = currentEventId ?? cluster.relatedEventId;

            const persisted = await persistExtractedDocumentIntoEvent(this.env.DB, {
              doc,
              section: cluster.section,
              topicHint: cluster.topicTitleEs,
              clusterDecision: decision,
              matchedEventId: matchedId,
              claims: res.verifiedClaims,
              signals: res.signals,
            });

            currentEventId = persisted.eventId;

            if (persisted.isSubstantialUpdate) {
              dirtyEvents.set(persisted.eventId, persisted.importanceScore);
            }
          }

          // Upsert embedding for the clustered event (production Workers AI + Vectorize)
          if (currentEventId) {
            const vector = await generateEmbedding(this.env, cluster.topicTitleEs);
            if (vector) {
              await upsertEventEmbedding(
                this.env,
                currentEventId,
                vector,
                cluster.section,
                new Date().toISOString()
              );
            }
          }

          // Mark ALL documents in this cluster as processed so none are re-extracted endlessly
          if (cluster.allDocIds.length > 0) {
            await this.env.DB.batch(
              cluster.allDocIds.map((id) =>
                this.env.DB.prepare("UPDATE documents SET processed = 1 WHERE id = ?").bind(id)
              )
            );
          }
        }

        const eventsNeedingDraft = Array.from(dirtyEvents.entries())
          .map(([eventId, importanceScore]) => ({ eventId, importanceScore }))
          .sort((a, b) => b.importanceScore - a.importanceScore)
          .slice(0, 14);

        return {
          clustersProcessed: clustered.plannedClusters.length,
          docsExtracted,
          verifiedClaimsCount,
          discardedClaimsCount,
          eventsNeedingDraft,
        };
      }
    );

    // Step 5: Conditional journalistic drafting (anthropic/claude-sonnet-5.5) in parallel batches of 4
    const drafted = await step.do(
      "draft-changed-events",
      { retries: { limit: 2, delay: "5 seconds", backoff: "exponential" } },
      async () => {
        if (!isOpenRouterConfigured(this.env) || extracted.eventsNeedingDraft.length === 0) {
          return { draftedCount: 0, longGapSummary: undefined as string | undefined };
        }

        let draftedCount = 0;
        const batchSize = 4;

        for (let i = 0; i < extracted.eventsNeedingDraft.length; i += batchSize) {
          const slice = extracted.eventsNeedingDraft.slice(i, i + batchSize);
          await Promise.all(
            slice.map(async (item) => {
              const ctx = await getEventDraftContext(this.env.DB, item.eventId);
              if (!ctx || ctx.claims.length === 0) return;

              try {
                const claimsBlock = ctx.claims
                  .map(
                    (c, idx) =>
                      `${idx + 1}. [${c.state.toUpperCase()} | ${c.kind}${
                        c.speaker ? ` | protagonista: ${c.speaker}` : ""
                      }] ${c.text} (Fuentes: ${c.sources.join(", ") || "sin fuente"})`
                  )
                  .join("\n");

                const res = await callOpenRouterJson({
                  env: this.env,
                  task: "drafting",
                  systemPrompt: DRAFTING_SYSTEM_PROMPT,
                  userPrompt: `Sección: ${ctx.section}\nTema: ${ctx.currentHeadline}\n\nAfirmaciones evaluadas:\n${claimsBlock}\n\nRedacta titular, resumen (entradilla), 2 a 4 párrafos de cuerpo narrativo, una línea de "whyHere" (por qué está en portada) y una frase corta de novedad ("updateSentence") para «Desde tu última visita».`,
                  schemaName: "draft_story",
                  jsonSchema: DRAFT_STORY_JSON_SCHEMA,
                  zodSchema: DraftStorySchema,
                });

                await applyDraftedEventCopy(this.env.DB, item.eventId, res.data);
                draftedCount += 1;
              } catch (err) {
                console.error(
                  JSON.stringify({
                    event: "drafting_error",
                    eventId: item.eventId,
                    error: err instanceof Error ? err.message : String(err),
                  })
                );
              }
            })
          );
        }

        // Precompute the >48h catch-up summary from top active events in D1
        let longGapSummary: string | undefined;
        try {
          const topEvents = await getRecentActiveEvents(this.env.DB, 3);
          if (topEvents.length > 0) {
            const summaryRes = await callOpenRouterJson({
              env: this.env,
              task: "drafting",
              systemPrompt: LONG_GAP_SUMMARY_PROMPT,
              userPrompt: `Principales acontecimientos recientes:\n${topEvents
                .slice(0, 6)
                .map((e) => `- ${e.headline}: ${e.summary}`)
                .join("\n")}`,
              schemaName: "long_gap_summary",
              jsonSchema: LONG_GAP_SUMMARY_JSON_SCHEMA,
              zodSchema: LongGapSummarySchema,
            });
            longGapSummary = summaryRes.data.summary;
          }
        } catch (err) {
          console.error(
            JSON.stringify({
              event: "long_gap_summary_error",
              error: err instanceof Error ? err.message : String(err),
            })
          );
        }

        return { draftedCount, longGapSummary };
      }
    );

    // Step 6: Build & publish the real EditionSnapshot from D1 to KV + R2
    const publication = await step.do("publish-edition-snapshot", async () => {
      const liveSnapshot = await buildEditionSnapshotFromD1(this.env.DB, drafted.longGapSummary);

      if (liveSnapshot) {
        await publishEditionSnapshot(this.env, liveSnapshot);
        return {
          mode: "live" as const,
          editionId: liveSnapshot.editionId,
          featuredCount: liveSnapshot.featured.length,
          compactCount: liveSnapshot.compact.length,
          alertsCount: liveSnapshot.alerts.length,
        };
      }

      // Demo content is fabricated: only seed it into an empty KV during local development.
      // In production, keep the previous real edition (or none) rather than publish fake news.
      const existing = await this.env.EDITION_KV.get("edition:latest");
      if (!existing && this.env.ENVIRONMENT === "development") {
        const fallbackSnapshot: EditionSnapshot = {
          ...DEMO_EDITION_SNAPSHOT,
          editionId: `demo-${startedAt.slice(0, 16).replace(/[:T]/g, "-")}`,
          publishedAtIso: startedAt,
        };
        await publishEditionSnapshot(this.env, fallbackSnapshot);
        return {
          mode: "fallback_demo" as const,
          editionId: fallbackSnapshot.editionId,
          featuredCount: fallbackSnapshot.featured.length,
          compactCount: fallbackSnapshot.compact.length,
          alertsCount: fallbackSnapshot.alerts.length,
        };
      }

      return {
        mode: "unchanged" as const,
        editionId: null,
        featuredCount: 0,
        compactCount: 0,
        alertsCount: 0,
      };
    });

    return {
      ok: true,
      startedAt,
      ingested,
      clustered: {
        plannedClusters: clustered.plannedClusters.length,
        discardedCount: clustered.discardedCount,
      },
      extracted: {
        clustersProcessed: extracted.clustersProcessed,
        docsExtracted: extracted.docsExtracted,
        verifiedClaimsCount: extracted.verifiedClaimsCount,
        discardedClaimsCount: extracted.discardedClaimsCount,
        eventsDrafted: drafted.draftedCount,
      },
      publication,
    };
  }
}

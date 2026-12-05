import type { AppContext } from "../ports/context.ts";
import type { EventSignals, SectionSlug } from "../types.ts";
import {
  getDocumentRawText,
  markDocumentsProcessed,
  persistExtractedDocumentIntoEvent,
  type VerifiedExtractedClaim,
} from "../db/repository.ts";
import {
  EXTRACTED_CLAIMS_JSON_SCHEMA,
  EXTRACTION_SYSTEM_PROMPT,
  ExtractedClaimsSchema,
} from "../llm/prompts.ts";
import { verifyLiteralQuote } from "../verification/literal.ts";
import type { PlannedCluster } from "./cluster.ts";
import { reconcileEventClaims } from "./reconcile.ts";
import { isWireOrigin, originLabel } from "../sources/aggregators.ts";
import { outletOf } from "../sources/catalog.ts";

/** Wire origin keys published first-hand by the agencies in the catalog (keyed by outlet). */
const AGENCY_OWN_WIRE: Record<string, string> = {
  efe: "wire:efe",
  europapress: "wire:europa-press",
};

/**
 * A document carrying a wire signature is a reproduction (level C) unless the source IS that
 * agency: its own dispatch is first-hand reporting (level B). The origin key stays the wire, so
 * outlets reproducing it never count as independent from the agency. The same holds for an
 * aggregator's item (origin `source:<outlet>` or `via:<host>`): it reproduces the linked outlet.
 */
export function isWireReproduction(sourceId: string, detectedOrigin: string | null): boolean {
  if (!detectedOrigin) return false;
  return AGENCY_OWN_WIRE[outletOf(sourceId)] !== detectedOrigin;
}

/** Events scoring below this never reach any list, so drafting them only costs tokens. */
export const MIN_DRAFT_SCORE = 12;

export interface ExtractionSummary {
  clustersProcessed: number;
  docsExtracted: number;
  extractionErrors: number;
  verifiedClaimsCount: number;
  discardedClaimsCount: number;
  liveModeActivated: string[];
  claimsMerged: number;
  claimsNewlyConfirmed: number;
  eventsNeedingDraft: Array<{ eventId: string; importanceScore: number }>;
}

/**
 * Combines the summaries of several extraction steps (one per batch of clusters): counts add up,
 * and the events to draft keep their highest score and the overall `maxDrafts` limit.
 */
export function mergeExtractionSummaries(summaries: ExtractionSummary[], maxDrafts: number): ExtractionSummary {
  const toDraft = new Map<string, number>();
  for (const s of summaries) {
    for (const e of s.eventsNeedingDraft) toDraft.set(e.eventId, Math.max(e.importanceScore, toDraft.get(e.eventId) ?? -Infinity));
  }
  const sum = (key: "clustersProcessed" | "docsExtracted" | "extractionErrors" | "verifiedClaimsCount" | "discardedClaimsCount" | "claimsMerged" | "claimsNewlyConfirmed") =>
    summaries.reduce((n, s) => n + s[key], 0);
  return {
    clustersProcessed: sum("clustersProcessed"),
    docsExtracted: sum("docsExtracted"),
    extractionErrors: sum("extractionErrors"),
    verifiedClaimsCount: sum("verifiedClaimsCount"),
    discardedClaimsCount: sum("discardedClaimsCount"),
    liveModeActivated: [...new Set(summaries.flatMap((s) => s.liveModeActivated))],
    claimsMerged: sum("claimsMerged"),
    claimsNewlyConfirmed: sum("claimsNewlyConfirmed"),
    eventsNeedingDraft: [...toDraft.entries()]
      .map(([eventId, importanceScore]) => ({ eventId, importanceScore }))
      .sort((a, b) => b.importanceScore - a.importanceScore)
      .slice(0, maxDrafts),
  };
}

interface DocExtraction {
  verifiedClaims: VerifiedExtractedClaim[];
  discardedInDoc: number;
  signals: EventSignals;
}

/** Fields of a document the extraction prompt needs. */
export interface ExtractionDocument {
  source_name: string;
  source_kind: string;
  default_level: string;
  detected_origin: string | null;
  url: string;
}

/** The extraction request for one document (shared with the provider benchmark). */
export function extractionUserPrompt(topic: string, doc: ExtractionDocument, rawText: string): string {
  const origin = !doc.detected_origin
    ? ""
    : isWireOrigin(doc.detected_origin)
      ? `, teletipo detectado: ${doc.detected_origin}`
      : `, agregador que reproduce un artículo de ${originLabel(doc.detected_origin)}`;
  return `Acontecimiento agrupado: ${topic}\nFuente: ${doc.source_name} (tipo ${doc.source_kind}, nivel base ${doc.default_level}${origin})\nURL: ${doc.url}\n\nTexto:\n${rawText.slice(0, 6000)}`;
}

/**
 * Pipeline stages 3, 4 & 6 (§7): per-document claim extraction (LLM, strict JSON), deterministic
 * verbatim verification (§1.3), then persistence + deterministic rules engine for every claim.
 */
export async function extractAndPersistClusters(
  ctx: AppContext,
  clusters: PlannedCluster[],
  options: { concurrency?: number; maxDrafts?: number } = {}
): Promise<ExtractionSummary> {
  const summary: ExtractionSummary = {
    clustersProcessed: 0,
    docsExtracted: 0,
    extractionErrors: 0,
    verifiedClaimsCount: 0,
    discardedClaimsCount: 0,
    liveModeActivated: [],
    claimsMerged: 0,
    claimsNewlyConfirmed: 0,
    eventsNeedingDraft: [],
  };

  if (!ctx.llm.isConfigured() || clusters.length === 0) return summary;

  const jobs = clusters.flatMap((cluster) => cluster.docsToExtract.map((doc) => ({ cluster, doc })));
  const results = new Map<string, DocExtraction>();
  const concurrency = options.concurrency ?? 6;

  for (let i = 0; i < jobs.length; i += concurrency) {
    await Promise.all(
      jobs.slice(i, i + concurrency).map(async ({ cluster, doc }) => {
        try {
          const rawText = await getDocumentRawText(ctx, doc);

          const res = await ctx.llm.generateJson({
            task: "extraction",
            systemPrompt: EXTRACTION_SYSTEM_PROMPT,
            userPrompt: extractionUserPrompt(cluster.topicTitleEs, doc, rawText),
            schemaName: "extracted_claims",
            jsonSchema: EXTRACTED_CLAIMS_JSON_SCHEMA,
            zodSchema: ExtractedClaimsSchema,
          });

          const verifiedClaims: VerifiedExtractedClaim[] = [];
          let discardedInDoc = 0;
          for (const claim of res.data.claims) {
            // §1.3: a claim without a verbatim fragment in the original document is discarded
            if (!verifyLiteralQuote(rawText, claim.literalQuote).verified) {
              discardedInDoc += 1;
              continue;
            }
            // Wire reproductions count as level C (§3.1), except the agency's own dispatch
            const level = isWireReproduction(doc.source_id, doc.detected_origin) ? "C" : claim.suggestedLevel;
            // Never promote beyond the source's default level (an outlet cannot be level A)
            const cappedLevel = doc.default_level === "A" ? level : level === "A" ? "B" : level;
            verifiedClaims.push({
              textEs: claim.textEs,
              kind: claim.kind,
              speaker: claim.speaker,
              literalQuote: claim.literalQuote,
              stance: claim.stance,
              level: cappedLevel,
              isCompetent: claim.isCompetentPrimary && cappedLevel === "A",
              // Same outlet = same origin, whichever of its feeds published it
              originKey: doc.detected_origin ?? `source:${outletOf(doc.source_id)}`,
            });
          }

          results.set(doc.id, { verifiedClaims, discardedInDoc, signals: res.data.signals });
        } catch (err) {
          summary.extractionErrors += 1;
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

  // Persist each cluster sequentially into a SINGLE event so multi-source evidence merges cleanly
  const dirtyEvents = new Map<string, number>();
  const touchedEvents = new Set<string>();

  for (const cluster of clusters) {
    let currentEventId: string | null = cluster.existingEventId;

    for (const doc of cluster.docsToExtract) {
      const res = results.get(doc.id);
      if (!res) continue;

      summary.docsExtracted += 1;
      summary.verifiedClaimsCount += res.verifiedClaims.length;
      summary.discardedClaimsCount += res.discardedInDoc;
      if (res.verifiedClaims.length === 0) continue;

      const decision: "mismo" | "relacionado" | "nuevo" = currentEventId
        ? "mismo"
        : cluster.relatedEventId
          ? "relacionado"
          : "nuevo";

      const persisted = await persistExtractedDocumentIntoEvent(ctx.db, {
        doc,
        section: cluster.section as SectionSlug,
        topicHint: cluster.topicTitleEs,
        clusterDecision: decision,
        matchedEventId: currentEventId ?? cluster.relatedEventId,
        claims: res.verifiedClaims,
        signals: res.signals,
      });

      currentEventId = persisted.eventId;
      touchedEvents.add(persisted.eventId);
      if (persisted.isSubstantialUpdate) {
        dirtyEvents.set(persisted.eventId, persisted.importanceScore);
      }
      if (persisted.activatedLiveMode && !summary.liveModeActivated.includes(persisted.eventId)) {
        summary.liveModeActivated.push(persisted.eventId);
      }
    }

    // Mark ALL documents of the cluster as processed so none is re-extracted endlessly
    await markDocumentsProcessed(ctx.db, cluster.allDocIds);
    summary.clustersProcessed += 1;
  }

  // §3.1 corroboration: merge equivalent claims reported by different outlets, then re-run the rules
  const touched = [...touchedEvents];
  for (let i = 0; i < touched.length; i += 4) {
    await Promise.all(
      touched.slice(i, i + 4).map(async (eventId) => {
        try {
          const result = await reconcileEventClaims(ctx, eventId);
          summary.claimsMerged += result.merged;
          if (result.outcome) {
            summary.claimsNewlyConfirmed += result.outcome.stateChanges.filter((c) => c.to === "confirmada").length;
            if (result.outcome.isSubstantialUpdate) {
              dirtyEvents.set(eventId, result.outcome.importanceScore);
            } else if (dirtyEvents.has(eventId)) {
              dirtyEvents.set(eventId, result.outcome.importanceScore);
            }
          }
        } catch (err) {
          console.error(
            JSON.stringify({
              event: "claim_reconciliation_error",
              eventId,
              error: err instanceof Error ? err.message : String(err),
            })
          );
        }
      })
    );
  }

  summary.eventsNeedingDraft = [...dirtyEvents.entries()]
    .map(([eventId, importanceScore]) => ({ eventId, importanceScore }))
    // Not worth drafting copy for events far below the front-page threshold
    .filter((e) => e.importanceScore >= MIN_DRAFT_SCORE)
    .sort((a, b) => b.importanceScore - a.importanceScore)
    .slice(0, options.maxDrafts ?? 14);

  return summary;
}

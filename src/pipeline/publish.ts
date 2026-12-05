import type { AppContext } from "../ports/context.ts";
import type { EditionSnapshot } from "../types.ts";
import { getLatestEditionSnapshot, publishEditionSnapshot } from "../db/repository.ts";
import { buildEditionSnapshotFromD1 } from "../edition/snapshot.ts";
import { DEMO_EDITION_SNAPSHOT } from "../demo-edition.ts";
import { draftLongGapSummary } from "./draft.ts";

export interface PublicationSummary {
  mode: "live" | "fallback_demo" | "unchanged";
  editionId: string | null;
  featuredCount: number;
  compactCount: number;
  alertsCount: number;
}

/**
 * Pipeline stage 8 (§7): publishes the precomputed snapshot to the key-value store (read path) and the blob store (history).
 * `refreshLongGap` asks the LLM for a new >48 h catch-up paragraph; otherwise the previous one
 * is reused so frequent live publications stay free of extra LLM calls.
 */
export async function publishCurrentEdition(
  ctx: AppContext,
  options: { refreshLongGap: boolean; startedAtIso?: string }
): Promise<PublicationSummary> {
  const previous = await getLatestEditionSnapshot(ctx);
  const previousLongGap =
    previous && !previous.isDemoData ? previous.sinceLastVisit.longGapSummary : undefined;

  let snapshot = await buildEditionSnapshotFromD1(ctx.db, { longGapSummary: previousLongGap });

  if (snapshot && (options.refreshLongGap || !previousLongGap)) {
    const fresh = await draftLongGapSummary(ctx, snapshot.featured);
    if (fresh) {
      snapshot = {
        ...snapshot,
        sinceLastVisit: { ...snapshot.sinceLastVisit, longGapSummary: fresh },
      };
    }
  }

  if (snapshot) {
    await publishEditionSnapshot(ctx, snapshot);
    return {
      mode: "live",
      editionId: snapshot.editionId,
      featuredCount: snapshot.featured.length,
      compactCount: snapshot.compact.length,
      alertsCount: snapshot.alerts.length,
    };
  }

  // Demo content is fabricated: only seed it into an empty KV during local development.
  // In production keep the previous real edition (or none) rather than publish fake news.
  if (!previous && ctx.config.environment === "development") {
    const startedAt = options.startedAtIso ?? new Date().toISOString();
    const fallback: EditionSnapshot = {
      ...DEMO_EDITION_SNAPSHOT,
      editionId: `demo-${startedAt.slice(0, 16).replace(/[:T]/g, "-")}`,
      publishedAtIso: startedAt,
    };
    await publishEditionSnapshot(ctx, fallback);
    return {
      mode: "fallback_demo",
      editionId: fallback.editionId,
      featuredCount: fallback.featured.length,
      compactCount: fallback.compact.length,
      alertsCount: fallback.alerts.length,
    };
  }

  return { mode: "unchanged", editionId: null, featuredCount: 0, compactCount: 0, alertsCount: 0 };
}

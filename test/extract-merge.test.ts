import { describe, expect, it } from "vitest";
import { mergeExtractionSummaries, type ExtractionSummary } from "../src/pipeline/extract.ts";

const summary = (over: Partial<ExtractionSummary>): ExtractionSummary => ({
  clustersProcessed: 0,
  docsExtracted: 0,
  extractionErrors: 0,
  verifiedClaimsCount: 0,
  discardedClaimsCount: 0,
  liveModeActivated: [],
  claimsMerged: 0,
  claimsNewlyConfirmed: 0,
  eventsNeedingDraft: [],
  ...over,
});

describe("mergeExtractionSummaries (extraction split in batches)", () => {
  it("adds counts up and keeps the most important events to draft, within the limit", () => {
    const merged = mergeExtractionSummaries(
      [
        summary({ clustersProcessed: 4, docsExtracted: 15, verifiedClaimsCount: 40, liveModeActivated: ["a"], eventsNeedingDraft: [{ eventId: "e1", importanceScore: 20 }, { eventId: "e2", importanceScore: 14 }] }),
        summary({ clustersProcessed: 3, docsExtracted: 9, extractionErrors: 1, liveModeActivated: ["a", "b"], eventsNeedingDraft: [{ eventId: "e2", importanceScore: 30 }, { eventId: "e3", importanceScore: 13 }] }),
      ],
      2
    );
    expect(merged).toMatchObject({ clustersProcessed: 7, docsExtracted: 24, extractionErrors: 1, verifiedClaimsCount: 40, liveModeActivated: ["a", "b"] });
    expect(merged.eventsNeedingDraft).toEqual([
      { eventId: "e2", importanceScore: 30 },
      { eventId: "e1", importanceScore: 20 },
    ]);
  });

  it("handles an edition without clusters", () => {
    expect(mergeExtractionSummaries([], 24)).toMatchObject({ clustersProcessed: 0, eventsNeedingDraft: [] });
  });
});

import { describe, expect, it } from "vitest";
import { splitEditionForPublication } from "../src/db/repository.ts";
import type { EditionSnapshot, EditionStoryView } from "../src/types.ts";

function story(id: string): EditionStoryView {
  return {
    id,
    section: "Nacional",
    headline: `Titular ${id}`,
    summary: "Resumen",
    meta: "2 fuentes",
    image: null,
    publishedAt: "10:00",
    updatedAt: "10:00",
    sourcesCount: 2,
    independentOrigins: 2,
    body: ["Cuerpo"],
    claims: { confirmado: [], segun: [], enDisputa: [], abierto: [] },
    timeline: [],
    sources: { oficiales: [], propia: [], teletipo: [] },
    related: [],
  };
}

describe("splitEditionForPublication", () => {
  it("keeps full stories only for what the edition shows and publishes every story separately", () => {
    const snapshot: EditionSnapshot = {
      editionId: "ed-1",
      publishedAtIso: "2026-11-27T10:00:00Z",
      editionTime: "11:00",
      editionDate: "Viernes",
      totalSources: 51,
      sinceLastVisit: { recentLabel: "", recentChanges: [], longGapLabel: "", longGapSummary: "" },
      alerts: [{ storyId: "alert", title: "A", shortTitle: "A", shortSource: "AEMET", meta: "" }],
      featured: [story("lead")],
      compact: [{ id: "compact", section: "Nacional", headline: "C", meta: "" }],
      sections: { Cultura: ["culture"] },
      day: [{ id: "river", section: "Nacional", headline: "R", summary: "", meta: "", updatedAt: "", updatedAtIso: "" }],
      storiesById: Object.fromEntries(
        ["lead", "compact", "alert", "culture", "river"].map((id) => [id, story(id)])
      ),
    };

    const { edition, stories } = splitEditionForPublication(snapshot);
    expect(Object.keys(edition.storiesById ?? {}).sort()).toEqual(["alert", "compact", "culture", "lead"]);
    expect(stories.map((s) => s.id).sort()).toEqual(["alert", "compact", "culture", "lead", "river"]);
    expect(edition.day?.[0]?.id).toBe("river");
    // The edition ships light stories; full ones go to their own files
    expect(edition.storiesById?.lead?.isPartial).toBe(true);
    expect(edition.featured[0]?.isPartial).toBe(true);
    expect(stories.every((s) => !s.isPartial)).toBe(true);
  });
});

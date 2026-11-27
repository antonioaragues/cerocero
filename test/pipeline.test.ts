import { describe, expect, it } from "vitest";
import { filterFreshItems } from "../src/pipeline/ingest.ts";
import { matchExistingEvent, rankClusters } from "../src/pipeline/cluster.ts";
import { isWireReproduction } from "../src/pipeline/extract.ts";
import { isOutOfScopeUrl } from "../src/sources/rss.ts";
import { ExtractedClaimsSchema } from "../src/llm/prompts.ts";
import { mergeEventSignals, parseEventSignals, type UnprocessedDocumentRow } from "../src/db/repository.ts";
import type { EventSignals, ParsedFeedItem } from "../src/types.ts";

function item(publishedAt: string): ParsedFeedItem {
  return {
    url: `https://example.es/${publishedAt}`,
    title: "Titular",
    summary: "Resumen",
    content: "Contenido",
    publishedAt,
    detectedOrigin: null,
  };
}

function doc(id: string, sourceId: string, overrides: Partial<UnprocessedDocumentRow> = {}): UnprocessedDocumentRow {
  return {
    id,
    source_id: sourceId,
    source_name: sourceId,
    source_kind: "medio",
    default_level: "B",
    site_url: "https://example.es",
    url: `https://example.es/${id}`,
    title: `Titular ${id}`,
    summary: "Resumen",
    language: "es",
    published_at: "2026-11-27T08:00:00Z",
    r2_key: null,
    detected_origin: null,
    image_url: null,
    image_caption: null,
    ...overrides,
  };
}

function cluster(
  clusterId: string,
  section: "nacional" | "internacional" | "economia",
  priority: "alta" | "media" | "baja",
  docs: UnprocessedDocumentRow[],
  existingEventId: string | null = null
) {
  return {
    clusterId,
    existingEventId,
    relatedEventId: null,
    section,
    topicTitleEs: clusterId,
    priority,
    docs,
    allDocIds: docs.map((d) => d.id),
    distinctSourcesCount: new Set(docs.map((d) => d.source_id)).size,
  };
}

describe("filterFreshItems (§2 actualidad)", () => {
  it("drops feed items published before the freshness cutoff and keeps undated ones", () => {
    const fresh = filterFreshItems(
      [item("2026-11-27T09:00:00Z"), item("2026-11-24T09:00:00Z"), item("not-a-date")],
      "2026-11-26T00:00:00Z"
    );
    expect(fresh.map((i) => i.publishedAt)).toEqual(["2026-11-27T09:00:00Z", "not-a-date"]);
  });
});

describe("rankClusters", () => {
  it("retires low-priority single-source clusters instead of spending extraction on them", () => {
    const { selected, retiredDocIds } = rankClusters(
      [
        cluster("boe-decree", "nacional", "baja", [doc("d1", "boe", { default_level: "A" })]),
        cluster("election", "nacional", "alta", [doc("d2", "elpais"), doc("d3", "abc"), doc("d4", "rtve")]),
      ],
      16,
      4
    );
    expect(selected.map((c) => c.clusterId)).toEqual(["election"]);
    expect(retiredDocIds).toEqual(["d1"]);
  });

  it("keeps low-priority stories that update an existing event", () => {
    const { selected } = rankClusters(
      [cluster("follow-up", "economia", "baja", [doc("d1", "ine")], "event-1")],
      16,
      4
    );
    expect(selected.map((c) => c.clusterId)).toEqual(["follow-up"]);
  });

  it("ranks broad coverage first, guarantees section variety and picks one document per source", () => {
    const { selected } = rankClusters(
      [
        cluster("n1", "nacional", "media", [doc("a", "s1"), doc("b", "s1"), doc("c", "s2")]),
        cluster("n2", "nacional", "alta", [doc("d", "s3"), doc("e", "s4"), doc("f", "s5"), doc("g", "s6")]),
        cluster("n3", "nacional", "alta", [doc("h", "s7"), doc("i", "s8")]),
        cluster("eco", "economia", "media", [doc("j", "s9")]),
      ],
      3,
      4
    );
    const ids = selected.map((c) => c.clusterId);
    expect(ids[0]).toBe("n2");
    expect(ids).toContain("eco");
    expect(ids).toHaveLength(3);
    const n1 = rankClusters([cluster("n1", "nacional", "media", [doc("a", "s1"), doc("b", "s1"), doc("c", "s2")])], 5, 4)
      .selected[0];
    expect(n1?.docsToExtract.map((d) => d.source_id)).toEqual(["s1", "s2"]);
  });
});

describe("mergeEventSignals", () => {
  const base: EventSignals = {
    impacto: "medio",
    consecuencia: "bajo",
    utilidadInmediata: "ninguno",
    alertCategory: "ninguno",
    isStatementOnlyControversy: true,
  };

  it("keeps the highest level per signal and any concrete alert category", () => {
    const merged = mergeEventSignals(
      { ...base, alertCategory: "transporte" },
      { ...base, impacto: "alto", utilidadInmediata: "alto", alertCategory: "ninguno" }
    );
    expect(merged.impacto).toBe("alto");
    expect(merged.utilidadInmediata).toBe("alto");
    expect(merged.alertCategory).toBe("transporte");
  });

  it("stops being a statement-only controversy as soon as one document reports facts", () => {
    expect(mergeEventSignals(base, { ...base, isStatementOnlyControversy: false }).isStatementOnlyControversy).toBe(
      false
    );
  });

  it("parses legacy signals without an alert category", () => {
    const parsed = parseEventSignals(
      JSON.stringify({ impacto: "alto", consecuencia: "medio", utilidadInmediata: "alto", isStatementOnlyControversy: false })
    );
    expect(parsed?.alertCategory).toBe("ninguno");
    expect(parseEventSignals("not json")).toBeNull();
  });
});

describe("isWireReproduction (§3.1 niveles)", () => {
  it("treats an agency's own dispatch as first-hand reporting", () => {
    expect(isWireReproduction("europapress", "wire:europa-press")).toBe(false);
    expect(isWireReproduction("efe", "wire:efe")).toBe(false);
  });

  it("treats an outlet republishing a wire as a reproduction", () => {
    expect(isWireReproduction("larazon", "wire:europa-press")).toBe(true);
    expect(isWireReproduction("europapress", "wire:efe")).toBe(true);
    expect(isWireReproduction("elpais", null)).toBe(false);
  });
});

describe("isOutOfScopeUrl (§4.1 fuera de alcance)", () => {
  it("drops sports and gossip sections by URL", () => {
    expect(isOutOfScopeUrl("https://www.marca.es/motor/motociclismo/2026/11/27/marquez.html")).toBe(true);
    expect(isOutOfScopeUrl("https://elpais.com/deportes/2026-11-27/final.html")).toBe(true);
    expect(isOutOfScopeUrl("https://www.bbc.com/sport/football/123")).toBe(true);
  });

  it("keeps news sections", () => {
    expect(isOutOfScopeUrl("https://elpais.com/espana/2026-11-27/debate.html")).toBe(false);
    expect(isOutOfScopeUrl("https://www.lemonde.fr/international/article/2026/11/27/x.html")).toBe(false);
    expect(isOutOfScopeUrl("not a url")).toBe(false);
  });
});

describe("matchExistingEvent (§3.3 safety net)", () => {
  const active = [
    { id: "pensiones", headline: "Las pensiones contributivas subirán un 3,5% en 2027 según las previsiones", section: "economia" as const },
    { id: "debate", headline: "Sánchez y Feijóo se enfrentan en el último debate electoral", section: "nacional" as const },
  ];

  it("reuses an existing event of the same section with a near-identical title", () => {
    expect(matchExistingEvent("El IPC se modera y las pensiones subirán un 3,5% en 2027", "economia", active)).toBe(
      "pensiones"
    );
  });

  it("does not merge across sections or unrelated stories", () => {
    expect(matchExistingEvent("Las pensiones subirán un 3,5% en 2027", "nacional", active)).toBeNull();
    expect(matchExistingEvent("La Guardia Civil desarticula un clan en Valladolid", "nacional", active)).toBeNull();
  });
});

describe("ExtractedClaimsSchema tolerance", () => {
  it("keeps the valid claims when the model returns one malformed claim", () => {
    const base = { kind: "hecho", speaker: null, stance: "apoya", suggestedLevel: "B", isCompetentPrimary: false };
    const parsed = ExtractedClaimsSchema.parse({
      section: "nacional",
      eventTopicHint: "x",
      claims: [
        { ...base, textEs: "El Congreso aprueba la reforma", literalQuote: "El Congreso aprobó ayer la reforma" },
        { ...base, textEs: "Corta", literalQuote: "abc" },
        { ...base, textEs: "Cita demasiado corta pero texto válido", literalQuote: "sí" },
      ],
      signals: {
        impacto: "medio",
        consecuencia: "medio",
        utilidadInmediata: "ninguno",
        alertCategory: "ninguno",
        isStatementOnlyControversy: false,
      },
    });
    expect(parsed.claims.map((c) => c.textEs)).toEqual([
      "El Congreso aprueba la reforma",
      "Cita demasiado corta pero texto válido",
    ]);
  });
});

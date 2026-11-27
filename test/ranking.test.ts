import { describe, expect, it } from "vitest";
import { isNearDuplicateHeadline, rankEditionEvents, RANKING_LIMITS, type RankableEvent } from "../src/edition/ranking.ts";
import type { EventSignals } from "../src/types.ts";

const NOW = Date.parse("2026-11-27T10:00:00Z");
const hoursAgo = (h: number) => new Date(NOW - h * 60 * 60 * 1000).toISOString();

type EventOverrides = Partial<Omit<RankableEvent, "signals">> & { signals?: Partial<EventSignals> };

function event(id: string, overrides: EventOverrides = {}): RankableEvent {
  const { signals, ...rest } = overrides;
  return {
    id,
    section: "nacional",
    independentOrigins: 3,
    confirmedCount: 1,
    lastSubstantialUpdateAt: hoursAgo(1),
    liveMode: false,
    ...rest,
    signals: {
      impacto: "medio",
      consecuencia: "medio",
      utilidadInmediata: "ninguno",
      alertCategory: "ninguno",
      isStatementOnlyControversy: false,
      ...signals,
    },
  };
}

describe("rankEditionEvents (§3.5 & §4.1)", () => {
  it("orders by importance and puts broad confirmed coverage ahead of single-source stories", () => {
    const ranked = rankEditionEvents(
      [
        event("single", { independentOrigins: 1, confirmedCount: 0, signals: { impacto: "alto", consecuencia: "alto" } }),
        event("broad", { independentOrigins: 6, confirmedCount: 2, signals: { impacto: "alto", consecuencia: "alto" } }),
      ],
      NOW
    );
    const order = [...ranked.featured, ...ranked.compact].map((e) => e.id);
    expect(order.indexOf("broad")).toBeLessThan(order.indexOf("single"));
  });

  it("only sends eligible, confirmed, recent notices to «Avisos» and never duplicates them", () => {
    const ranked = rankEditionEvents(
      [
        event("aemet", {
          signals: { utilidadInmediata: "alto", alertCategory: "meteorologia" },
        }),
        event("boe-decree", {
          // Immediate utility claimed by the model but no eligible category: not an alert
          signals: { utilidadInmediata: "alto", alertCategory: "ninguno" },
        }),
        event("old-strike", {
          lastSubstantialUpdateAt: hoursAgo(RANKING_LIMITS.alertMaxAgeHours + 2),
          signals: { utilidadInmediata: "alto", alertCategory: "huelga" },
        }),
      ],
      NOW
    );
    expect(ranked.alerts.map((e) => e.id)).toEqual(["aemet"]);
    const listed = [...ranked.featured, ...ranked.compact].map((e) => e.id);
    expect(listed).not.toContain("aemet");
    expect(listed).toContain("boe-decree");
  });

  it("drops stale events from the front page but keeps them in their section", () => {
    const ranked = rankEditionEvents(
      [event("fresh"), event("stale", { lastSubstantialUpdateAt: hoursAgo(RANKING_LIMITS.frontMaxAgeHours + 1) })],
      NOW
    );
    const front = [...ranked.featured, ...ranked.compact].map((e) => e.id);
    expect(front).toEqual(["fresh"]);
    expect(ranked.sections.nacional.map((e) => e.id)).toEqual(["fresh", "stale"]);
  });

  it("features between 3 and 7 stories and never pads beyond the stories that exist", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      event(`e${i}`, { independentOrigins: 8, signals: { impacto: "alto", consecuencia: "alto" } })
    );
    expect(rankEditionEvents(many, NOW).featured).toHaveLength(RANKING_LIMITS.maxFeatured);

    const two = [event("a"), event("b")];
    const quiet = rankEditionEvents(two, NOW);
    expect(quiet.featured).toHaveLength(2);
    expect(quiet.compact).toHaveLength(0);
  });

  it("lets a story sink as its activity decays without new updates", () => {
    const ranked = rankEditionEvents(
      [
        event("yesterday", { lastSubstantialUpdateAt: hoursAgo(30) }),
        event("just-now", { lastSubstantialUpdateAt: hoursAgo(0.2) }),
      ],
      NOW
    );
    expect(ranked.featured[0]?.id).toBe("just-now");
  });

  it("groups each section separately, ordered by importance", () => {
    const ranked = rankEditionEvents(
      [
        event("eco-low", { section: "economia", independentOrigins: 1 }),
        event("eco-high", { section: "economia", independentOrigins: 5, signals: { impacto: "alto" } }),
        event("intl", { section: "internacional" }),
      ],
      NOW
    );
    expect(ranked.sections.economia.map((e) => e.id)).toEqual(["eco-high", "eco-low"]);
    expect(ranked.sections.internacional.map((e) => e.id)).toEqual(["intl"]);
  });
});

describe("near-duplicate protection", () => {
  it("keeps only the strongest version of the same story in a section", () => {
    const ranked = rankEditionEvents(
      [
        event("strong", {
          section: "economia",
          independentOrigins: 4,
          headline: "Las pensiones contributivas subirán un 3,5% en 2027 tras el dato de inflación",
        }),
        event("weak", {
          section: "economia",
          independentOrigins: 1,
          headline: "Las pensiones contributivas subirán un 3,5% en 2027 según las previsiones",
        }),
        event("other", { section: "economia", headline: "El BCE mantiene los tipos de interés" }),
      ],
      NOW
    );
    const ids = [...ranked.featured, ...ranked.compact].map((e) => e.id);
    expect(ids).toContain("strong");
    expect(ids).not.toContain("weak");
    expect(ids).toContain("other");
  });

  it("does not merge different stories that share a few words", () => {
    expect(
      isNearDuplicateHeadline(
        "La Policía Nacional detiene a tres hombres por un secuestro en Calatayud",
        "La Policía Nacional detiene a un hombre por un robo en Sevilla"
      )
    ).toBe(false);
  });
});

describe("isNearDuplicateHeadline on real edition pairs", () => {
  it("detects the duplicated pensions story seen in a real edition", () => {
    expect(
      isNearDuplicateHeadline(
        "Las pensiones contributivas subirán un 3,5% en 2027 tras el dato de inflación de noviembre",
        "Las pensiones contributivas subirán un 3,5% en 2027 según las previsiones de la Seguridad Social"
      )
    ).toBe(true);
  });

  it("keeps distinct stories from the same edition apart", () => {
    expect(
      isNearDuplicateHeadline(
        "Fallece una mujer tras ser apuñalada por su expareja en un domicilio de Bilbao",
        "El autor confeso del crimen de Bullas ingresa en prisión tras entregarse en Santander"
      )
    ).toBe(false);
    expect(
      isNearDuplicateHeadline(
        "Dos técnicos italianos mueren en un ataque en Kuwait",
        "Egipto detiene a un conductor por el accidente de un camión cisterna que causó 31 muertos"
      )
    ).toBe(false);
  });
});

describe("front page corroboration rule", () => {
  it("keeps single-source, unconfirmed, medium-impact stories in their section only", () => {
    const ranked = rankEditionEvents(
      [
        event("tigre", {
          section: "internacional",
          independentOrigins: 1,
          confirmedCount: 0,
          signals: { impacto: "medio", consecuencia: "alto" },
        }),
        event("major-single", {
          section: "internacional",
          independentOrigins: 1,
          confirmedCount: 0,
          signals: { impacto: "alto", consecuencia: "alto" },
        }),
        event("uk-mortgages", {
          section: "economia",
          independentOrigins: 1,
          confirmedCount: 0,
          signals: { impacto: "alto", consecuencia: "alto" },
        }),
        event("one-rating", {
          section: "nacional",
          independentOrigins: 1,
          confirmedCount: 0,
          signals: { impacto: "alto", consecuencia: "medio" },
        }),
        event("corroborated", { section: "internacional", independentOrigins: 2, confirmedCount: 0 }),
      ],
      NOW
    );
    const front = [...ranked.featured, ...ranked.compact].map((e) => e.id);
    expect(front).not.toContain("tigre");
    expect(front).toContain("major-single");
    // Thematic sections need corroboration; hard news needs both ratings high
    expect(front).not.toContain("uk-mortgages");
    expect(front).not.toContain("one-rating");
    expect(front).toContain("corroborated");
    expect(ranked.sections.internacional.map((e) => e.id)).toContain("tigre");
  });
});

describe("«El resto del día» (§4.1 list policy)", () => {
  it("collects every other story updated in the last 24 h, newest first, never repeating the front page", () => {
    const strong = (id: string, h: number) =>
      event(id, { independentOrigins: 6, confirmedCount: 2, lastSubstantialUpdateAt: hoursAgo(h), signals: { impacto: "alto", consecuencia: "alto" } });
    const weak = (id: string, h: number) =>
      event(id, { independentOrigins: 1, confirmedCount: 0, lastSubstantialUpdateAt: hoursAgo(h), signals: { impacto: "bajo", consecuencia: "bajo" } });

    const ranked = rankEditionEvents(
      [strong("top", 1), weak("older", 5), weak("newer", 0.5), weak("yesterday", RANKING_LIMITS.dayWindowHours + 3)],
      NOW
    );
    const front = [...ranked.featured, ...ranked.compact].map((e) => e.id);
    expect(front).toEqual(["top"]);
    expect(ranked.day.map((e) => e.id)).toEqual(["newer", "older"]);
  });

  it("lets a story that stopped having news leave the front page after a day", () => {
    const ranked = rankEditionEvents(
      [event("stale-big", { independentOrigins: 8, confirmedCount: 3, lastSubstantialUpdateAt: hoursAgo(26), signals: { impacto: "alto", consecuencia: "alto" } })],
      NOW
    );
    expect([...ranked.featured, ...ranked.compact]).toHaveLength(0);
    expect(ranked.sections.nacional.map((e) => e.id)).toEqual(["stale-big"]);
  });
});

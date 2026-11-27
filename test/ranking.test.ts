import { describe, expect, it } from "vitest";
import { rankEditionEvents, RANKING_LIMITS, type RankableEvent } from "../src/edition/ranking.ts";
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

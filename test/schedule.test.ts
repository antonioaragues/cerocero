import { describe, expect, it } from "vitest";
import { planScheduledAction, workflowInstanceId } from "../src/schedule.ts";

const at = (hhmm: string) => new Date(`2026-11-27T${hhmm}:00Z`);

describe("planScheduledAction (§7 3-speed dispatcher)", () => {
  it("runs the full edition on :00 and :30", () => {
    expect(planScheduledAction(at("10:00"), false)).toBe("edition");
    expect(planScheduledAction(at("10:30"), true)).toBe("edition");
  });

  it("runs a mid-edition refresh on :15 and :45", () => {
    expect(planScheduledAction(at("10:15"), false)).toBe("refresh");
    expect(planScheduledAction(at("10:45"), true)).toBe("refresh");
  });

  it("runs a focused live update on other ticks only while an event is live", () => {
    expect(planScheduledAction(at("10:06"), true)).toBe("live");
    expect(planScheduledAction(at("10:06"), false)).toBe("radar_only");
    expect(planScheduledAction(at("10:39"), false)).toBe("radar_only");
  });

  it("builds deterministic instance IDs so retried ticks are idempotent", () => {
    expect(workflowInstanceId("edition", at("10:30"))).toBe("edition-2026-11-27-10-30");
    expect(workflowInstanceId("edition", at("10:30"))).toBe(workflowInstanceId("edition", at("10:30")));
  });
});

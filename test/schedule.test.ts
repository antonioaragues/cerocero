import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCHEDULE,
  jobInstanceId,
  localHourMinute,
  planScheduledAction,
  scheduleFromVars,
} from "../src/schedule.ts";

const utc = (iso: string) => new Date(`${iso}Z`);

describe("planScheduledAction (§7 scheduler)", () => {
  it("runs the edition at 07, 15 and 23 h Madrid time by default (winter, UTC+1)", () => {
    expect(planScheduledAction(utc("2026-12-05T06:00:00"), false)).toBe("edition");
    expect(planScheduledAction(utc("2026-12-05T14:00:00"), false)).toBe("edition");
    expect(planScheduledAction(utc("2026-12-05T22:00:00"), true)).toBe("edition");
  });

  it("follows daylight saving time (summer, UTC+2)", () => {
    expect(planScheduledAction(utc("2026-07-01T05:00:00"), false)).toBe("edition");
    expect(planScheduledAction(utc("2026-07-01T06:00:00"), false)).toBe("radar_only");
  });

  it("only the first tick of an edition hour starts it", () => {
    expect(planScheduledAction(utc("2026-12-05T06:03:00"), false)).toBe("radar_only");
    expect(planScheduledAction(utc("2026-12-05T06:30:00"), false)).toBe("radar_only");
  });

  it("runs no edition at night or outside the edition hours", () => {
    for (const hour of ["23", "00", "02", "05", "07", "10"]) {
      expect(planScheduledAction(utc(`2026-12-05T${hour}:00:00`), false)).toBe("radar_only");
    }
  });

  it("skips live updates unless they are enabled", () => {
    expect(planScheduledAction(utc("2026-12-05T10:06:00"), true)).toBe("radar_only");
    const live = { ...DEFAULT_SCHEDULE, liveUpdates: true };
    expect(planScheduledAction(utc("2026-12-05T10:06:00"), true, live)).toBe("live");
    expect(planScheduledAction(utc("2026-12-05T10:06:00"), false, live)).toBe("radar_only");
    expect(planScheduledAction(utc("2026-12-05T14:00:00"), true, live)).toBe("edition");
  });

  it("builds deterministic instance IDs so retried ticks are idempotent", () => {
    expect(jobInstanceId("edition", utc("2026-11-27T10:30:00"))).toBe("edition-2026-11-27-10-30");
    expect(jobInstanceId("edition", utc("2026-11-27T10:30:00"))).toBe(jobInstanceId("edition", utc("2026-11-27T10:30:00")));
  });
});

describe("scheduleFromVars", () => {
  it("uses the defaults when nothing is set", () => {
    expect(scheduleFromVars({})).toEqual(DEFAULT_SCHEDULE);
  });

  it("reads hours, time zone and live updates", () => {
    expect(scheduleFromVars({ EDITION_HOURS: "8, 12,16,20,12", EDITION_TIMEZONE: "UTC", LIVE_UPDATES: "1" })).toEqual({
      editionHours: [8, 12, 16, 20],
      timeZone: "UTC",
      liveUpdates: true,
    });
  });

  it("falls back to the defaults on invalid values", () => {
    const s = scheduleFromVars({ EDITION_HOURS: "25, x", EDITION_TIMEZONE: "Mars/Olympus" });
    expect(s.editionHours).toEqual(DEFAULT_SCHEDULE.editionHours);
    expect(s.timeZone).toBe("Europe/Madrid");
  });

  it("converts instants to local time", () => {
    expect(localHourMinute(utc("2026-12-05T22:59:00"), "Europe/Madrid")).toEqual({ hour: 23, minute: 59 });
    expect(localHourMinute(utc("2026-12-05T23:00:00"), "Europe/Madrid")).toEqual({ hour: 0, minute: 0 });
  });
});

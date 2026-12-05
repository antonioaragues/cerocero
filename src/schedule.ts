/**
 * Scheduler plan (§7). The cron fires every 3 minutes; each tick always runs the zero-LLM radar,
 * and at most one background job is started:
 * - at the configured edition hours (local time) → full edition (every source, clustering,
 *   verification, drafting)
 * - any other tick while an event is in «En vivo / Crítico» mode, only if live updates are on →
 *   focused live update
 *
 * Defaults: editions at 07:00, 15:00 and 23:00 Madrid time, no live updates. Configurable with
 * EDITION_HOURS, EDITION_TIMEZONE and LIVE_UPDATES.
 */
export type ScheduledAction = "edition" | "live" | "radar_only";

export interface ScheduleConfig {
  /** Local hours (0-23) at which a full edition starts */
  editionHours: number[];
  /** IANA time zone of editionHours */
  timeZone: string;
  /** Run focused updates every tick while an event is live (spends LLM credits) */
  liveUpdates: boolean;
}

export interface ScheduleVars {
  /** Comma-separated local hours, e.g. "7,15,23" */
  EDITION_HOURS?: string;
  /** IANA time zone, e.g. "Europe/Madrid" */
  EDITION_TIMEZONE?: string;
  /** "1" enables live updates */
  LIVE_UPDATES?: string;
}

export const DEFAULT_SCHEDULE: ScheduleConfig = {
  editionHours: [7, 15, 23],
  timeZone: "Europe/Madrid",
  liveUpdates: false,
};

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Reads the schedule from plain variables; invalid values fall back to the defaults. */
export function scheduleFromVars(vars: ScheduleVars): ScheduleConfig {
  const hours = (vars.EDITION_HOURS ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter((h) => /^\d{1,2}$/.test(h))
    .map(Number)
    .filter((h) => h >= 0 && h <= 23);
  const timeZone = vars.EDITION_TIMEZONE?.trim();
  return {
    editionHours: hours.length ? [...new Set(hours)].sort((a, b) => a - b) : DEFAULT_SCHEDULE.editionHours,
    timeZone: timeZone && isValidTimeZone(timeZone) ? timeZone : DEFAULT_SCHEDULE.timeZone,
    liveUpdates: vars.LIVE_UPDATES === "1",
  };
}

/** Hour and minute of an instant in a time zone (daylight saving time included). */
export function localHourMinute(instant: Date, timeZone: string): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const read = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { hour: read("hour"), minute: read("minute") };
}

export function planScheduledAction(
  scheduledTime: Date,
  hasLiveEvents: boolean,
  schedule: ScheduleConfig = DEFAULT_SCHEDULE
): ScheduledAction {
  const { hour, minute } = localHourMinute(scheduledTime, schedule.timeZone);
  // The cron fires every 3 minutes: the first tick of the hour starts the edition
  if (minute < 3 && schedule.editionHours.includes(hour)) return "edition";
  if (schedule.liveUpdates && hasLiveEvents) return "live";
  return "radar_only";
}

/** Deterministic job IDs so a retried cron tick never starts the same run twice. */
export function jobInstanceId(prefix: string, scheduledTime: Date): string {
  return `${prefix}-${scheduledTime.toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
}

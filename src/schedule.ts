/**
 * 3-speed dispatcher (§7). The cron fires every 3 minutes; each tick always runs the zero-LLM
 * radar, and at most one workflow is started:
 * - :00 and :30 → full edition (every source, clustering, verification, drafting)
 * - :15 and :45 → mid-edition refresh over the fresh radar documents (agencies, official alerts)
 * - any other tick while an event is in «En vivo / Crítico» mode → focused live update
 */
export type ScheduledAction = "edition" | "refresh" | "live" | "radar_only";

export function planScheduledAction(scheduledTime: Date, hasLiveEvents: boolean): ScheduledAction {
  const minuteInHalfHour = scheduledTime.getUTCMinutes() % 30;
  if (minuteInHalfHour < 3) return "edition";
  if (minuteInHalfHour >= 15 && minuteInHalfHour < 18) return "refresh";
  if (hasLiveEvents) return "live";
  return "radar_only";
}

/** Deterministic workflow instance IDs so a retried cron tick never starts the same run twice. */
export function workflowInstanceId(prefix: string, scheduledTime: Date): string {
  return `${prefix}-${scheduledTime.toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
}

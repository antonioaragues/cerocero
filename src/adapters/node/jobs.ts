/** In-process cron for Node; jobs themselves run through src/adapters/sql/jobs.ts. */

/**
 * Calls `tick` at every multiple of `everyMinutes` (UTC), like a cron of `*\/3 * * * *`.
 * A tick that is still running when the next one is due makes that one skip. Returns a stop function.
 */
export function startCron(tick: (scheduledAt: Date) => Promise<unknown>, everyMinutes = 3): () => void {
  const periodMs = everyMinutes * 60_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  let stopped = false;

  const scheduleNext = () => {
    if (stopped) return;
    const next = Math.ceil((Date.now() + 1) / periodMs) * periodMs;
    timer = setTimeout(async () => {
      if (!busy) {
        busy = true;
        try {
          await tick(new Date(next));
        } catch (err) {
          console.error(JSON.stringify({ event: "cron_tick_failed", error: err instanceof Error ? err.message : String(err) }));
        } finally {
          busy = false;
        }
      }
      scheduleNext();
    }, next - Date.now());
  };

  scheduleNext();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

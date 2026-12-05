import type { Database } from "../../ports/database.ts";
import type { KeyValueStore } from "../../ports/storage.ts";

/**
 * Key-value store as a table of the database (SQLite, libSQL/Turso…): one place to back up and no
 * extra service. Entries with a TTL are invisible once expired and purged on the next write.
 */
export function sqlKv(db: Database): KeyValueStore {
  let ready: Promise<unknown> | null = null;
  const init = () =>
    (ready ??= db
      .prepare("CREATE TABLE IF NOT EXISTS kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER)")
      .run());

  return {
    async get(key) {
      await init();
      const row = await db
        .prepare("SELECT value FROM kv_store WHERE key = ? AND (expires_at IS NULL OR expires_at > ?)")
        .bind(key, Date.now())
        .first<{ value: string }>();
      return row ? row.value : null;
    },
    async put(key, value, options) {
      await init();
      const now = Date.now();
      await db.batch([
        db
          .prepare("INSERT OR REPLACE INTO kv_store (key, value, expires_at) VALUES (?, ?, ?)")
          .bind(key, value, options?.ttlSeconds ? now + options.ttlSeconds * 1000 : null),
        db.prepare("DELETE FROM kv_store WHERE expires_at IS NOT NULL AND expires_at <= ?").bind(now),
      ]);
    },
    async delete(key) {
      await init();
      await db.prepare("DELETE FROM kv_store WHERE key = ?").bind(key).run();
    },
  };
}

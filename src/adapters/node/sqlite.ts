import { DatabaseSync, type StatementSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Database, RunResult, Statement } from "../../ports/database.ts";

type SqlValue = null | number | bigint | string | Uint8Array;

/** D1 accepts booleans and undefined; SQLite does not. */
function toSqlValue(value: unknown): SqlValue {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number" || typeof value === "bigint" || typeof value === "string") return value;
  if (value instanceof Uint8Array) return value;
  return JSON.stringify(value);
}

/** node:sqlite returns null-prototype rows; the core expects plain objects. */
const plain = <T>(row: unknown): T => ({ ...(row as object) }) as T;

/** Statements that can also run synchronously, so a batch is one uninterrupted transaction. */
interface SqliteStatement extends Statement {
  runSync(): RunResult;
}

/**
 * SQLite (node:sqlite, Node ≥ 22.13) behind the Database port. Same SQL dialect as D1, so the
 * repository and the migrations work unchanged.
 */
export function sqliteDatabase(raw: DatabaseSync): Database {
  const cache = new Map<string, StatementSync>();
  const prepared = (sql: string) => {
    let stmt = cache.get(sql);
    if (!stmt) {
      stmt = raw.prepare(sql);
      cache.set(sql, stmt);
    }
    return stmt;
  };

  const statement = (sql: string, params: SqlValue[] = []): SqliteStatement => ({
    bind: (...values: unknown[]) => statement(sql, values.map(toSqlValue)),
    all: async <T>() => ({ results: prepared(sql).all(...params).map((r) => plain<T>(r)) }),
    first: async <T>() => {
      const row = prepared(sql).get(...params);
      return row ? plain<T>(row) : null;
    },
    run: async () => statement(sql, params).runSync(),
    runSync: () => ({ meta: { changes: Number(prepared(sql).run(...params).changes) } }),
  });

  return {
    prepare: (sql) => statement(sql),
    async batch(statements) {
      raw.exec("BEGIN");
      try {
        const results = statements.map((s) => (s as SqliteStatement).runSync());
        raw.exec("COMMIT");
        return results;
      } catch (err) {
        raw.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

/** Opens (or creates) the database file with sensible settings for a single-process server. */
export function openSqlite(path: string): DatabaseSync {
  const raw = new DatabaseSync(path);
  raw.exec("PRAGMA journal_mode = WAL");
  raw.exec("PRAGMA foreign_keys = ON");
  raw.exec("PRAGMA busy_timeout = 5000");
  return raw;
}

/**
 * Applies the pending files of `migrations/` (the same ones D1 uses), in name order, each in its
 * own transaction. Returns the names applied now.
 */
export function applyMigrations(raw: DatabaseSync, dir: string): string[] {
  raw.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
  const done = new Set(
    raw.prepare("SELECT name FROM schema_migrations").all().map((r) => String((r as { name: string }).name))
  );
  const pending = readdirSync(dir)
    .filter((f) => f.endsWith(".sql") && !done.has(f))
    .sort();
  for (const name of pending) {
    const sql = readFileSync(join(dir, name), "utf8");
    raw.exec("BEGIN");
    try {
      raw.exec(sql);
      raw.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(name, new Date().toISOString());
      raw.exec("COMMIT");
    } catch (err) {
      raw.exec("ROLLBACK");
      throw new Error(`La migración ${name} ha fallado: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return pending;
}

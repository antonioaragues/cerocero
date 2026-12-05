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

/** Runs a multi-statement script on node:sqlite atomically. */
export function sqliteScript(raw: DatabaseSync): (sql: string) => Promise<void> {
  return async (sql) => {
    raw.exec("BEGIN");
    try {
      raw.exec(sql);
      raw.exec("COMMIT");
    } catch (err) {
      raw.exec("ROLLBACK");
      throw err;
    }
  };
}

/** A database plus a way to run migration scripts (node:sqlite, libSQL/Turso). */
export interface MigrationTarget {
  db: Database;
  execScript(sql: string): Promise<void>;
}

/**
 * Applies the pending files of `migrations/` (the same ones D1 uses), in name order, each in one
 * atomic script together with its entry in `schema_migrations`. Returns the names applied now.
 */
export async function applyMigrations(target: MigrationTarget, dir: string): Promise<string[]> {
  await target.db
    .prepare("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)")
    .run();
  const res = await target.db.prepare("SELECT name FROM schema_migrations").all<{ name: string }>();
  const done = new Set((res.results ?? []).map((r) => String(r.name)));
  const pending = readdirSync(dir)
    .filter((f) => /^[\w.-]+\.sql$/.test(f) && !done.has(f))
    .sort();
  for (const name of pending) {
    const sql = readFileSync(join(dir, name), "utf8");
    try {
      await target.execScript(
        `${sql}\n;\nINSERT INTO schema_migrations (name, applied_at) VALUES ('${name}', '${new Date().toISOString()}');`
      );
    } catch (err) {
      throw new Error(`La migración ${name} ha fallado: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return pending;
}

import type { DatabaseSync } from "node:sqlite";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import type { BlobStore, KeyValueStore } from "../../ports/storage.ts";

/** Key-value store as a table of the same SQLite file (one file to back up). */
export function sqliteKv(raw: DatabaseSync): KeyValueStore {
  raw.exec(
    "CREATE TABLE IF NOT EXISTS kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER)"
  );
  const getStmt = raw.prepare("SELECT value FROM kv_store WHERE key = ? AND (expires_at IS NULL OR expires_at > ?)");
  const putStmt = raw.prepare("INSERT OR REPLACE INTO kv_store (key, value, expires_at) VALUES (?, ?, ?)");
  const delStmt = raw.prepare("DELETE FROM kv_store WHERE key = ?");
  const purgeStmt = raw.prepare("DELETE FROM kv_store WHERE expires_at IS NOT NULL AND expires_at <= ?");

  return {
    async get(key) {
      const row = getStmt.get(key, Date.now()) as { value: string } | undefined;
      return row ? row.value : null;
    },
    async put(key, value, options) {
      const expiresAt = options?.ttlSeconds ? Date.now() + options.ttlSeconds * 1000 : null;
      putStmt.run(key, value, expiresAt);
      // Expired entries are invisible already; this keeps the table small
      purgeStmt.run(Date.now());
    },
    async delete(key) {
      delStmt.run(key);
    },
  };
}

/** Blob store on the local filesystem (or any mounted volume). Keys are relative paths. */
export function fileBlobStore(rootDir: string): BlobStore {
  const root = resolve(rootDir);
  const pathFor = (key: string) => {
    const full = resolve(root, key);
    if (!full.startsWith(root + sep)) throw new Error(`Clave de fichero no válida: ${key}`);
    return full;
  };

  return {
    async get(key) {
      try {
        return await readFile(pathFor(key), "utf8");
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw err;
      }
    },
    async put(key, body) {
      const path = pathFor(key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, body, "utf8");
    },
  };
}

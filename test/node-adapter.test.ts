import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { applyMigrations, openSqlite, sqliteDatabase } from "../src/adapters/node/sqlite.ts";
import { fileBlobStore, sqliteKv } from "../src/adapters/node/stores.ts";
import { inProcessScheduler } from "../src/adapters/node/jobs.ts";
import { createHttpServer, serveStatic } from "../src/adapters/node/server.ts";
import { createNodeContext } from "../src/adapters/node/context.ts";
import {
  getActiveLiveEvents,
  getDocumentRawText,
  getLatestEditionSnapshot,
  getSourceHealth,
  publishEditionSnapshot,
  resetLocalEditorialState,
  seedSourceCatalog,
  storeIngestedDocument,
} from "../src/db/repository.ts";
import { SOURCE_CATALOG } from "../src/sources/catalog.ts";
import { DEMO_EDITION_SNAPSHOT } from "../src/demo-edition.ts";
import type { AppContext } from "../src/ports/context.ts";

const ROOT = process.cwd();
let dir: string;
let raw: DatabaseSync;
let ctx: AppContext;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cerocero-"));
  raw = openSqlite(join(dir, "test.sqlite"));
  applyMigrations(raw, join(ROOT, "migrations"));
  ctx = createNodeContext(raw, { ENVIRONMENT: "development" }, dir);
});

afterEach(() => {
  raw.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("SQLite behind the Database port (same migrations as D1)", () => {
  it("applies every migration once", () => {
    expect(applyMigrations(raw, join(ROOT, "migrations"))).toEqual([]);
    const tables = raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name);
    expect(tables).toEqual(expect.arrayContaining(["sources", "documents", "events", "claims", "evidence", "editions"]));
  });

  it("runs the real repository queries: catalog, documents, raw text, health", async () => {
    await seedSourceCatalog(ctx.db);
    expect((await getSourceHealth(ctx.db)).length).toBe(SOURCE_CATALOG.length);

    const source = SOURCE_CATALOG[0]!;
    const item = {
      url: "https://example.org/noticia",
      title: "Titular",
      summary: "Resumen",
      content: "Texto original completo de la noticia",
      publishedAt: new Date().toISOString(),
      detectedOrigin: null,
    };
    const stored = await storeIngestedDocument(ctx, source, item);
    expect(stored.inserted).toBe(true);
    expect((await storeIngestedDocument(ctx, source, item)).inserted).toBe(false);

    // With the file blob store the original text lives on disk, not in the database
    const doc = { id: stored.id, r2_key: stored.r2Key, title: "Titular", summary: "Resumen" };
    expect(await getDocumentRawText(ctx, doc)).toBe("Texto original completo de la noticia");
    expect(await getActiveLiveEvents(ctx.db)).toEqual([]);
  });

  it("publishes and reads an edition through the SQLite key-value store", async () => {
    await publishEditionSnapshot(ctx, DEMO_EDITION_SNAPSHOT);
    expect((await getLatestEditionSnapshot(ctx))?.editionId).toBe(DEMO_EDITION_SNAPSHOT.editionId);
    await resetLocalEditorialState(ctx);
    expect(await getLatestEditionSnapshot(ctx)).toBeNull();
  });

  it("rolls back a failed batch as a whole", async () => {
    const db = sqliteDatabase(raw);
    await expect(
      db.batch([
        db.prepare("INSERT INTO editions (id, published_at, snapshot_r2_key, stories_count, sources_count, long_gap_summary) VALUES ('e1', 'x', '', 0, 0, '')"),
        db.prepare("INSERT INTO tabla_inexistente VALUES (1)"),
      ])
    ).rejects.toThrow();
    expect(await db.prepare("SELECT id FROM editions WHERE id = 'e1'").first()).toBeNull();
  });
});

describe("Node stores", () => {
  it("key-value entries expire after their TTL", async () => {
    const kv = sqliteKv(raw);
    await kv.put("a", "1", { ttlSeconds: 60 });
    expect(await kv.get("a")).toBe("1");
    vi.useFakeTimers({ now: Date.now() + 61_000 });
    expect(await kv.get("a")).toBeNull();
    vi.useRealTimers();
  });

  it("the file blob store refuses keys outside its directory", async () => {
    const blobs = fileBlobStore(join(dir, "blobs"));
    await blobs.put("raw/x/1.txt", "hola");
    expect(await blobs.get("raw/x/1.txt")).toBe("hola");
    expect(await blobs.get("raw/x/2.txt")).toBeNull();
    await expect(blobs.put("../fuera.txt", "x")).rejects.toThrow(/no válida/);
  });
});

describe("in-process job scheduler", () => {
  it("runs a job in the background, records its status and ignores a repeated id", async () => {
    const edition = vi.fn(async () => ({ ok: true }));
    const jobs = inProcessScheduler(raw, ctx, { runners: { edition } });
    const params = { trigger: "cron" as const, startedAt: "2026-12-05T10:00:00Z" };
    expect(await jobs.start("edition", params, "edition-1")).toEqual({ id: "edition-1", started: true });
    expect(await jobs.start("edition", params, "edition-1")).toEqual({ id: "edition-1", started: false });
    await jobs.idle();
    expect(edition).toHaveBeenCalledOnce();
    expect(await jobs.status("edition-1")).toMatchObject({ status: "complete", output: { ok: true } });
  });

  it("records failures and marks jobs left running by a dead process as interrupted", async () => {
    const jobs = inProcessScheduler(raw, ctx, {
      runners: { refresh: async () => Promise.reject(new Error("sin red")) },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await jobs.start("refresh", { eventIds: [], reason: "manual", startedAt: "x" }, "r-1");
    await jobs.idle();
    expect(await jobs.status("r-1")).toMatchObject({ status: "errored", error: "sin red" });

    raw.prepare("INSERT INTO jobs (id, name, params, status, created_at, updated_at) VALUES ('old', 'edition', '{}', 'running', 'x', 'x')").run();
    const restarted = inProcessScheduler(raw, ctx);
    expect(await restarted.status("old")).toMatchObject({ status: "interrupted" });
  });
});

describe("Node HTTP server", () => {
  it("serves the API and the PWA from one process", async () => {
    const server = createHttpServer({ ctx, jobs: inProcessScheduler(raw, ctx) }, ROOT);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const health = await (await fetch(`${base}/api/health`)).json();
      expect(health).toMatchObject({ ok: true, environment: "development", blobStoreAvailable: true });
      expect((await fetch(`${base}/api/edition`)).status).toBe(200); // demo, development only
      const home = await fetch(`${base}/`);
      expect(home.headers.get("content-type")).toContain("text/html");
      expect((await fetch(`${base}/app.js`)).headers.get("content-type")).toContain("javascript");
      expect((await fetch(`${base}/seccion/nacional`)).status).toBe(200); // SPA fallback
      expect((await fetch(`${base}/no-existe.png`)).status).toBe(404);
      expect((await fetch(`${base}/api/admin/republish`, { method: "POST" })).status).toBe(200);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  it("never serves files outside public/", async () => {
    expect((await serveStatic(ROOT, "/../package.json")).status).not.toBe(200);
  });
});

describe("LLM usage recording (llm_calls)", () => {
  it("stores every attempt and summarises cost per task, provider and model", async () => {
    const { llmCallRecorder, summarizeLlmUsage } = await import("../src/llm/usage.ts");
    const record = llmCallRecorder(ctx.db);
    await record({ task: "extraction", provider: "openrouter", model: "a/b", ok: true, usage: { promptTokens: 100, completionTokens: 10 }, costUsd: 0.002, latencyMs: 800 });
    await record({ task: "extraction", provider: "openrouter", model: "a/b", ok: true, usage: { promptTokens: 50, completionTokens: 5 }, costUsd: 0.001, latencyMs: 400 });
    await record({ task: "drafting", provider: "openai", model: "gpt-5", ok: true, usage: { promptTokens: 10 }, latencyMs: 1200 });
    await record({ task: "drafting", provider: "groq", model: "llama", ok: false, error: "HTTP 503", latencyMs: 90 });

    const summary = await summarizeLlmUsage(ctx.db, new Date(Date.now() - 60_000).toISOString());
    expect(summary.totals).toEqual({ calls: 4, failures: 1, costUsd: 0.003, callsWithoutCost: 1 });
    expect(summary.rows[0]).toMatchObject({
      task: "extraction",
      provider: "openrouter",
      model: "a/b",
      calls: 2,
      promptTokens: 150,
      completionTokens: 15,
      costUsd: 0.003,
      avgLatencyMs: 600,
    });
  });

  it("is exposed to admins in /api/admin/llm-usage", async () => {
    const { handleApiRequest } = await import("../src/http/api.ts");
    const res = await handleApiRequest(new Request("http://x/api/admin/llm-usage?hours=48"), { ctx, jobs: inProcessScheduler(raw, ctx) });
    expect(res?.status).toBe(200);
    expect(await res?.json()).toMatchObject({ hours: 48, rows: [], totals: { calls: 0 } });
  });
});

import { describe, expect, it, vi } from "vitest";
import { constantTimeEqual, handleApiRequest } from "../src/http/api.ts";
import type { AppContext } from "../src/ports/context.ts";
import type { Database } from "../src/ports/database.ts";
import type { JobScheduler } from "../src/ports/jobs.ts";
import type { KeyValueStore } from "../src/ports/storage.ts";
import type { EditionSnapshot } from "../src/types.ts";

/** The portable API runs on plain Node: in-memory stores, a fake scheduler, no Cloudflare. */
function memoryKv(initial: Record<string, string> = {}): KeyValueStore {
  const data = new Map(Object.entries(initial));
  return {
    get: async (key) => data.get(key) ?? null,
    put: async (key, value) => void data.set(key, value),
    delete: async (key) => void data.delete(key),
  };
}

function emptyDb(): Database {
  const statement = {
    bind: () => statement,
    all: async () => ({ results: [] }),
    first: async () => null,
    run: async () => ({ meta: { changes: 0 } }),
  };
  return { prepare: () => statement, batch: async () => [] } as unknown as Database;
}

function deps(options: { environment?: string; adminToken?: string; kv?: KeyValueStore } = {}) {
  const ctx: AppContext = {
    config: { environment: options.environment ?? "production", adminToken: options.adminToken },
    db: emptyDb(),
    kv: options.kv ?? memoryKv(),
    llm: { isConfigured: () => true, generateJson: vi.fn() },
  };
  const jobs: JobScheduler = {
    start: vi.fn(async (_job, _params, id) => ({ id: id ?? "job-1", started: true })),
    status: vi.fn(async (id) => (id === "job-1" ? { status: "running" } : null)),
  };
  return { ctx, jobs };
}

const edition = { editionId: "ed-1", publishedAtIso: "2026-12-05T10:00:00Z", featured: [], compact: [] } as unknown as EditionSnapshot;
const get = (path: string, headers: Record<string, string> = {}) => new Request(`https://cerocero.org${path}`, { headers });
const post = (path: string, headers: Record<string, string> = {}) =>
  new Request(`https://cerocero.org${path}`, { method: "POST", headers });

describe("handleApiRequest", () => {
  it("leaves non-API paths to the platform (static PWA)", async () => {
    expect(await handleApiRequest(get("/"), deps())).toBeNull();
  });

  it("serves the published edition with an ETag and answers 304 when unchanged", async () => {
    const d = deps({ kv: memoryKv({ "edition:latest": JSON.stringify(edition) }) });
    const res = await handleApiRequest(get("/api/edition"), d);
    expect(res?.status).toBe(200);
    expect(res?.headers.get("ETag")).toBe('"ed-1"');
    const again = await handleApiRequest(get("/api/edition", { "If-None-Match": '"ed-1"' }), d);
    expect(again?.status).toBe(304);
  });

  it("never serves demo content in production", async () => {
    expect((await handleApiRequest(get("/api/edition"), deps()))?.status).toBe(503);
    expect((await handleApiRequest(get("/api/edition"), deps({ environment: "development" })))?.status).toBe(200);
  });

  it("reports what the runtime provides in /api/health", async () => {
    const body = await (await handleApiRequest(get("/api/health"), deps()))!.json();
    expect(body).toMatchObject({ ok: true, llmConfigured: true, embeddingsAvailable: false, blobStoreAvailable: false });
  });

  it("protects admin endpoints with the admin token", async () => {
    const d = deps({ adminToken: "secreto-de-prueba" });
    expect((await handleApiRequest(post("/api/admin/run-edition"), d))?.status).toBe(401);
    const ok = await handleApiRequest(post("/api/admin/run-edition", { Authorization: "Bearer secreto-de-prueba" }), d);
    expect(ok?.status).toBe(202);
    expect(d.jobs.start).toHaveBeenCalledWith("edition", expect.objectContaining({ trigger: "manual" }));
  });

  it("asks the scheduler for a job's status", async () => {
    const d = deps({ environment: "development" });
    expect((await handleApiRequest(get("/api/admin/jobs/job-1"), d))?.status).toBe(200);
    expect((await handleApiRequest(get("/api/admin/jobs/otro"), d))?.status).toBe(404);
    // The old path keeps working for existing scripts
    expect((await handleApiRequest(get("/api/admin/workflows/job-1"), d))?.status).toBe(200);
  });
});

describe("constantTimeEqual", () => {
  it("compares tokens without relying on platform-specific crypto", () => {
    expect(constantTimeEqual("abc", "abc")).toBe(true);
    expect(constantTimeEqual("abc", "abd")).toBe(false);
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
  });
});

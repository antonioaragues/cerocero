import type { EditionSnapshot, EditionStoryView } from "../types.ts";
import type { AppContext } from "../ports/context.ts";
import type { JobScheduler } from "../ports/jobs.ts";
import { SOURCE_CATALOG } from "../sources/catalog.ts";
import {
  getActiveLiveEvents,
  getLatestEditionSnapshot,
  getSourceHealth,
  getStoryFromLatestEdition,
  resetLocalEditorialState,
} from "../db/repository.ts";
import { publishCurrentEdition } from "../pipeline/publish.ts";
import { runFastRadarTick, runSchedulerTick } from "../jobs/tick.ts";
import { LLM_CALLS_RETENTION_DAYS, summarizeLlmUsage } from "../llm/usage.ts";
import { DEMO_EDITION_SNAPSHOT } from "../demo-edition.ts";

/**
 * Read API and admin endpoints, runtime-agnostic: standard Request/Response, an AppContext and a
 * JobScheduler. Returns null for anything outside /api/ so the platform can serve the PWA.
 */
export interface ApiDeps {
  ctx: AppContext;
  jobs: JobScheduler;
}

export function jsonResponse(
  body: unknown,
  status = 200,
  cacheControl = "public, max-age=60",
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}

/** Demo content is fabricated and must never be presented as real news outside local development. */
function isDemoFallbackAllowed(ctx: AppContext): boolean {
  return ctx.config.environment === "development";
}

/** Constant-time comparison (no early exit on the first different byte). */
export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBuf = enc.encode(a);
  const bBuf = enc.encode(b);
  if (aBuf.byteLength !== bBuf.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < aBuf.byteLength; i++) diff |= aBuf[i]! ^ bBuf[i]!;
  return diff === 0;
}

export function isAuthorizedAdmin(request: Request, ctx: AppContext): boolean {
  const adminToken = ctx.config.adminToken;
  if (!adminToken) {
    return ctx.config.environment === "development";
  }
  const auth = request.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return false;
  return constantTimeEqual(token, adminToken);
}

async function getCurrentEdition(ctx: AppContext): Promise<EditionSnapshot | null> {
  return (await getLatestEditionSnapshot(ctx)) ?? (isDemoFallbackAllowed(ctx) ? DEMO_EDITION_SNAPSHOT : null);
}

/** A story ficha of the latest published edition (the demo edition only in local development). */
export async function findPublishedStory(ctx: AppContext, storyId: string): Promise<EditionStoryView | null> {
  return (
    (await getStoryFromLatestEdition(ctx, storyId)) ??
    (isDemoFallbackAllowed(ctx) ? DEMO_EDITION_SNAPSHOT.featured.find((s) => s.id === storyId) : undefined) ??
    null
  );
}

export async function handleApiRequest(request: Request, { ctx, jobs }: ApiDeps): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) return null;

  // Health & platform status endpoint (operations)
  if (url.pathname === "/api/health" && request.method === "GET") {
    const [edition, sources] = await Promise.all([
      getLatestEditionSnapshot(ctx),
      getSourceHealth(ctx.db).catch(() => []),
    ]);
    const editionAgeMinutes = edition ? Math.round((Date.now() - Date.parse(edition.publishedAtIso)) / 60000) : null;
    return jsonResponse(
      {
        ok: true,
        environment: ctx.config.environment,
        llmConfigured: ctx.llm.isConfigured(),
        embeddingsAvailable: Boolean(ctx.embeddings),
        vectorIndexAvailable: Boolean(ctx.vectors),
        blobStoreAvailable: Boolean(ctx.blobs),
        edition: edition
          ? {
              id: edition.editionId,
              publishedAt: edition.publishedAtIso,
              ageMinutes: editionAgeMinutes,
              stories: edition.featured.length + edition.compact.length,
              isDemoData: Boolean(edition.isDemoData),
            }
          : null,
        sources: {
          configured: SOURCE_CATALOG.length,
          failing: sources
            .filter((s) => s.last_error)
            .map((s) => ({ id: s.id, error: s.last_error, lastSuccessAt: s.last_success_at })),
        },
      },
      200,
      "no-store"
    );
  }

  // Read-only precomputed edition endpoint (zero LLM calls per reader)
  if (url.pathname === "/api/edition" && request.method === "GET") {
    const edition = await getCurrentEdition(ctx);
    if (!edition) {
      return jsonResponse(
        { error: "edition_unavailable", message: "Todavía no hay ninguna edición publicada" },
        503,
        "no-store",
        { "Retry-After": "300" }
      );
    }
    // Cheap polling: the client revalidates with If-None-Match every couple of minutes
    const etag = `"${edition.editionId}"`;
    const cacheControl = "public, max-age=30, stale-while-revalidate=120";
    if (request.headers.get("If-None-Match") === etag) {
      return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": cacheControl } });
    }
    return jsonResponse(edition, 200, cacheControl, { ETag: etag });
  }

  // Individual story ficha endpoint
  if (url.pathname.startsWith("/api/stories/") && request.method === "GET") {
    const storyId = decodeURIComponent(url.pathname.slice("/api/stories/".length));
    const story = await findPublishedStory(ctx, storyId);

    if (!story) {
      return jsonResponse({ error: "Acontecimiento no encontrado" }, 404, "no-store");
    }
    return jsonResponse(story, 200, "public, max-age=60");
  }

  // Sources catalog endpoint (transparency)
  if (url.pathname === "/api/sources" && request.method === "GET") {
    return jsonResponse(
      {
        total: SOURCE_CATALOG.length,
        sources: SOURCE_CATALOG.map((s) => ({
          id: s.id,
          name: s.name,
          kind: s.kind,
          defaultLevel: s.defaultLevel,
          sectionHint: s.sectionHint,
          language: s.language,
          tier: s.tier,
          siteUrl: s.siteUrl,
        })),
      },
      200,
      "public, max-age=3600"
    );
  }

  if (url.pathname.startsWith("/api/admin/")) {
    return handleAdminRequest(request, url, { ctx, jobs });
  }

  return jsonResponse({ error: "Ruta no encontrada" }, 404, "no-store");
}

async function handleAdminRequest(request: Request, url: URL, { ctx, jobs }: ApiDeps): Promise<Response> {
  if (!isAuthorizedAdmin(request, ctx)) {
    return jsonResponse({ error: "No autorizado" }, 401, "no-store");
  }

  // `workflowInstanceId` is kept for older scripts; `jobId` is the neutral name
  const started = (id: string) =>
    jsonResponse({ ok: true, jobId: id, workflowInstanceId: id, statusUrl: `/api/admin/jobs/${id}` }, 202, "no-store");

  // Trigger an on-demand full edition
  if (url.pathname === "/api/admin/run-edition" && request.method === "POST") {
    const job = await jobs.start("edition", { trigger: "manual", startedAt: new Date().toISOString() });
    return started(job.id);
  }

  // Trigger an on-demand focused refresh over fresh radar documents
  if (url.pathname === "/api/admin/run-refresh" && request.method === "POST") {
    const live = await getActiveLiveEvents(ctx.db);
    const job = await jobs.start("refresh", {
      eventIds: live.map((e) => e.id),
      reason: "manual",
      startedAt: new Date().toISOString(),
    });
    return started(job.id);
  }

  // Inspect a background job's status & output (/api/admin/workflows/<id> still works as an alias)
  const jobPath = ["/api/admin/jobs/", "/api/admin/workflows/"].find((p) => url.pathname.startsWith(p));
  if (jobPath && request.method === "GET") {
    const instanceId = decodeURIComponent(url.pathname.slice(jobPath.length));
    const status = await jobs.status(instanceId);
    if (!status) {
      return jsonResponse({ error: "Ejecución no encontrada" }, 404, "no-store");
    }
    return jsonResponse({ id: instanceId, ...status }, 200, "no-store");
  }

  // Reset local editorial state and re-run cleanly (development only)
  if (url.pathname === "/api/admin/reset" && request.method === "POST") {
    if (ctx.config.environment !== "development") {
      return jsonResponse({ error: "Solo disponible en desarrollo" }, 403, "no-store");
    }
    await resetLocalEditorialState(ctx);
    return jsonResponse(
      { ok: true, message: "Estado editorial reiniciado (documentos listos para reprocesar)" },
      200,
      "no-store"
    );
  }

  // Rebuild and publish the edition from the database without any LLM call (e.g. after a manual correction)
  if (url.pathname === "/api/admin/republish" && request.method === "POST") {
    const publication = await publishCurrentEdition(ctx, { refreshLongGap: false });
    return jsonResponse({ ok: true, ...publication }, 200, "no-store");
  }

  // Run exactly what one scheduler tick does (optionally simulating its time: ?time=ISO)
  if (url.pathname === "/api/admin/run-cron" && request.method === "POST") {
    const timeParam = url.searchParams.get("time");
    const scheduledAt = timeParam ? new Date(timeParam) : new Date();
    if (Number.isNaN(scheduledAt.getTime())) {
      return jsonResponse({ error: "Parámetro time no válido" }, 400, "no-store");
    }
    return jsonResponse({ ok: true, ...(await runSchedulerTick(ctx, jobs, scheduledAt)) }, 200, "no-store");
  }

  // LLM usage and cost per task, provider and model (?hours=24, up to the retention window)
  if (url.pathname === "/api/admin/llm-usage" && request.method === "GET") {
    const hours = Number(url.searchParams.get("hours") ?? 24);
    if (!Number.isFinite(hours) || hours <= 0) {
      return jsonResponse({ error: "Parámetro hours no válido" }, 400, "no-store");
    }
    const window = Math.min(hours, LLM_CALLS_RETENTION_DAYS * 24);
    const sinceIso = new Date(Date.now() - window * 60 * 60 * 1000).toISOString();
    return jsonResponse({ hours: window, ...(await summarizeLlmUsage(ctx.db, sinceIso)) }, 200, "no-store");
  }

  // Trigger a fast radar tick
  if (url.pathname === "/api/admin/run-radar" && request.method === "POST") {
    const result = await runFastRadarTick(ctx);
    return jsonResponse({ ok: true, ...result }, 200, "no-store");
  }

  return jsonResponse({ error: "Ruta de administración desconocida" }, 404, "no-store");
}

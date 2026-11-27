import type { EditionSnapshot, Env } from "./types.ts";
import { SOURCE_CATALOG, getSourcesByTier } from "./sources/catalog.ts";
import {
  expireStaleLiveEvents,
  getActiveLiveEvents,
  getLatestEditionSnapshot,
  getSourceHealth,
  getStoryFromLatestEdition,
  pruneOldRawText,
  resetLocalEditorialState,
  retireStaleDocuments,
  seedSourceCatalog,
} from "./db/repository.ts";
import { ingestSources } from "./pipeline/ingest.ts";
import { publishCurrentEdition } from "./pipeline/publish.ts";
import { DEMO_EDITION_SNAPSHOT } from "./demo-edition.ts";
import { isOpenRouterConfigured } from "./llm/openrouter.ts";
import { planScheduledAction, workflowInstanceId } from "./schedule.ts";

export { EditionWorkflow } from "./workflows/edition.ts";
export { LiveEventWorkflow } from "./workflows/live-event.ts";

function jsonResponse(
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

/**
 * Demo content is fabricated and must never be presented as real news outside local development.
 */
function isDemoFallbackAllowed(env: Env): boolean {
  return env.ENVIRONMENT === "development";
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const aBuf = enc.encode(a);
  const bBuf = enc.encode(b);
  if (aBuf.byteLength !== bBuf.byteLength) return false;
  return crypto.subtle.timingSafeEqual(aBuf, bBuf);
}

async function isAuthorizedAdmin(request: Request, env: Env): Promise<boolean> {
  if (!env.ADMIN_TOKEN) {
    return env.ENVIRONMENT === "development";
  }
  const auth = request.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return false;
  return constantTimeEqual(token, env.ADMIN_TOKEN);
}

async function getCurrentEdition(env: Env): Promise<EditionSnapshot | null> {
  return (await getLatestEditionSnapshot(env)) ?? (isDemoFallbackAllowed(env) ? DEMO_EDITION_SNAPSHOT : null);
}

/**
 * Zero-LLM radar tick (§7 «Radar rápido»): conditional polling of the fast sources so their new
 * documents are already in D1 when a refresh, live update or edition needs them.
 */
async function runFastRadarTick(env: Env): Promise<{
  radarSourcesChecked: number;
  newDocuments: number;
  failedFeeds: number;
  staleDocumentsRetired: number;
  liveEventsExpired: number;
}> {
  await seedSourceCatalog(env.DB);
  const liveEventsExpired = await expireStaleLiveEvents(env.DB);
  const staleDocumentsRetired = await retireStaleDocuments(env.DB);
  await pruneOldRawText(env.DB);
  const radar = await ingestSources(env, getSourcesByTier("radar"), { itemsPerFeed: 8 });
  return {
    radarSourcesChecked: radar.sourcesChecked,
    newDocuments: radar.newDocumentsCount,
    failedFeeds: radar.failedFeeds,
    staleDocumentsRetired,
    liveEventsExpired,
  };
}

async function startWorkflowOnce<T>(
  workflow: Workflow<T>,
  id: string,
  params: T
): Promise<{ id: string; started: boolean }> {
  try {
    const instance = await workflow.create({ id, params });
    return { id: instance.id, started: true };
  } catch (err) {
    // An existing instance with the same ID means this tick already ran (cron retry)
    console.log(
      JSON.stringify({
        event: "workflow_start_skipped",
        id,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return { id, started: false };
  }
}

async function getWorkflowStatus(env: Env, instanceId: string) {
  for (const workflow of [env.EDITION_WORKFLOW, env.LIVE_EVENT_WORKFLOW]) {
    try {
      const instance = await workflow.get(instanceId);
      return await instance.status();
    } catch {
      // Try the next workflow binding
    }
  }
  return null;
}

/**
 * One cron tick: zero-LLM radar, then at most one workflow according to the 3-speed plan (§7).
 */
async function runCronTick(env: Env, scheduledAt: Date, cron = "manual") {
  const radar = await runFastRadarTick(env);
  const liveEvents = await getActiveLiveEvents(env.DB);
  const action = planScheduledAction(scheduledAt, liveEvents.length > 0);
  const startedAt = scheduledAt.toISOString();

  let workflow: { id: string; started: boolean } | null = null;
  if (action === "edition") {
    workflow = await startWorkflowOnce(env.EDITION_WORKFLOW, workflowInstanceId("edition", scheduledAt), {
      trigger: "cron",
      startedAt,
    });
  } else if (action === "refresh" || action === "live") {
    workflow = await startWorkflowOnce(env.LIVE_EVENT_WORKFLOW, workflowInstanceId(action, scheduledAt), {
      eventIds: liveEvents.map((e) => e.id),
      reason: action === "live" ? "live_mode" : "mid_edition_refresh",
      startedAt,
    });
  }

  const summary = {
    event: "cron_tick",
    cron,
    scheduledAt: startedAt,
    action,
    liveEvents: liveEvents.length,
    workflow,
    ...radar,
  };
  console.log(JSON.stringify(summary));
  return summary;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Health & platform status endpoint (operations)
    if (url.pathname === "/api/health" && request.method === "GET") {
      const [edition, sources] = await Promise.all([
        getLatestEditionSnapshot(env),
        getSourceHealth(env.DB).catch(() => []),
      ]);
      const editionAgeMinutes = edition
        ? Math.round((Date.now() - Date.parse(edition.publishedAtIso)) / 60000)
        : null;
      return jsonResponse(
        {
          ok: true,
          environment: env.ENVIRONMENT ?? "development",
          openRouterConfigured: isOpenRouterConfigured(env),
          workersAiBound: Boolean(env.AI),
          vectorizeBound: Boolean(env.VECTOR_INDEX),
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
      const edition = await getCurrentEdition(env);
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
      const story =
        (await getStoryFromLatestEdition(env, storyId)) ??
        (isDemoFallbackAllowed(env)
          ? DEMO_EDITION_SNAPSHOT.featured.find((s) => s.id === storyId)
          : undefined) ??
        null;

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
      if (!(await isAuthorizedAdmin(request, env))) {
        return jsonResponse({ error: "No autorizado" }, 401, "no-store");
      }

      // Trigger an on-demand full edition
      if (url.pathname === "/api/admin/run-edition" && request.method === "POST") {
        const instance = await env.EDITION_WORKFLOW.create({
          params: { trigger: "manual", startedAt: new Date().toISOString() },
        });
        return jsonResponse(
          { ok: true, workflowInstanceId: instance.id, statusUrl: `/api/admin/workflows/${instance.id}` },
          202,
          "no-store"
        );
      }

      // Trigger an on-demand focused refresh over fresh radar documents
      if (url.pathname === "/api/admin/run-refresh" && request.method === "POST") {
        const live = await getActiveLiveEvents(env.DB);
        const instance = await env.LIVE_EVENT_WORKFLOW.create({
          params: {
            eventIds: live.map((e) => e.id),
            reason: "manual",
            startedAt: new Date().toISOString(),
          },
        });
        return jsonResponse(
          { ok: true, workflowInstanceId: instance.id, statusUrl: `/api/admin/workflows/${instance.id}` },
          202,
          "no-store"
        );
      }

      // Inspect a Workflow execution status & output
      if (url.pathname.startsWith("/api/admin/workflows/") && request.method === "GET") {
        const instanceId = decodeURIComponent(url.pathname.slice("/api/admin/workflows/".length));
        const status = await getWorkflowStatus(env, instanceId);
        if (!status) {
          return jsonResponse({ error: "Ejecución no encontrada" }, 404, "no-store");
        }
        return jsonResponse({ id: instanceId, ...status }, 200, "no-store");
      }

      // Reset local editorial state and re-run cleanly (development only)
      if (url.pathname === "/api/admin/reset" && request.method === "POST") {
        if (env.ENVIRONMENT !== "development") {
          return jsonResponse({ error: "Solo disponible en desarrollo" }, 403, "no-store");
        }
        await resetLocalEditorialState(env);
        return jsonResponse(
          { ok: true, message: "Estado editorial reiniciado (documentos listos para reprocesar)" },
          200,
          "no-store"
        );
      }

      // Rebuild and publish the edition from D1 without any LLM call (e.g. after a manual correction)
      if (url.pathname === "/api/admin/republish" && request.method === "POST") {
        const publication = await publishCurrentEdition(env, { refreshLongGap: false });
        return jsonResponse({ ok: true, ...publication }, 200, "no-store");
      }

      // Run exactly what one cron tick does (optionally simulating its time: ?time=ISO)
      if (url.pathname === "/api/admin/run-cron" && request.method === "POST") {
        const timeParam = url.searchParams.get("time");
        const scheduledAt = timeParam ? new Date(timeParam) : new Date();
        if (Number.isNaN(scheduledAt.getTime())) {
          return jsonResponse({ error: "Parámetro time no válido" }, 400, "no-store");
        }
        return jsonResponse({ ok: true, ...(await runCronTick(env, scheduledAt)) }, 200, "no-store");
      }

      // Trigger a fast radar tick
      if (url.pathname === "/api/admin/run-radar" && request.method === "POST") {
        const result = await runFastRadarTick(env);
        return jsonResponse({ ok: true, ...result }, 200, "no-store");
      }

      return jsonResponse({ error: "Ruta de administración desconocida" }, 404, "no-store");
    }

    if (url.pathname.startsWith("/api/")) {
      return jsonResponse({ error: "Ruta no encontrada" }, 404, "no-store");
    }

    // Serve PWA static assets from public/
    return env.ASSETS.fetch(request);
  },

  /**
   * 3-speed Cron dispatcher (§7), see planScheduledAction.
   */
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runCronTick(env, new Date(controller.scheduledTime), controller.cron));
  },
} satisfies ExportedHandler<Env>;

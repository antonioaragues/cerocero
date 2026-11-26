import type { Env } from "./types.ts";
import { SOURCE_CATALOG, getSourcesByTier } from "./sources/catalog.ts";
import { fetchSourceFeed } from "./sources/ingest.ts";
import {
  expireStaleLiveEvents,
  getActiveLiveEvents,
  getLatestEditionSnapshot,
  getSourceFetchHeaders,
  getStoryFromLatestEdition,
  resetLocalEditorialState,
  seedSourceCatalog,
  storeIngestedDocument,
  updateSourceFetchState,
} from "./db/repository.ts";
import { DEMO_EDITION_SNAPSHOT } from "./demo-edition.ts";
import { isOpenRouterConfigured } from "./llm/openrouter.ts";

export { EditionWorkflow } from "./workflows/edition.ts";
export { LiveEventWorkflow } from "./workflows/live-event.ts";

function jsonResponse(body: unknown, status = 200, cacheControl = "public, max-age=60"): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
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

/**
 * Lightweight 2-3 minute radar check (zero LLM cost).
 * Polls ETag/If-Modified-Since on radar-tier sources and checks active live events.
 */
async function runFastRadarTick(env: Env): Promise<{
  radarSourcesChecked: number;
  newDocuments: number;
  liveWorkflowsTriggered: number;
}> {
  await seedSourceCatalog(env.DB);
  await expireStaleLiveEvents(env.DB);

  const radarSources = getSourcesByTier("radar");
  let newDocuments = 0;

  const results = await Promise.all(
    radarSources.map(async (source) => {
      const prev = await getSourceFetchHeaders(env.DB, source.id);
      const fetched = await fetchSourceFeed(source, prev);
      await updateSourceFetchState(env.DB, source.id, fetched.etag, fetched.lastModified);
      return fetched;
    })
  );

  for (const res of results) {
    if (res.status !== "modified") continue;
    for (const item of res.items.slice(0, 5)) {
      const stored = await storeIngestedDocument(env, res.source, item);
      if (stored.inserted) newDocuments += 1;
    }
  }

  const activeLiveEvents = await getActiveLiveEvents(env.DB);
  let liveWorkflowsTriggered = 0;

  for (const liveEvent of activeLiveEvents) {
    await env.LIVE_EVENT_WORKFLOW.create({
      params: {
        eventId: liveEvent.id,
        reason: "scheduled_live_tick",
        startedAt: new Date().toISOString(),
      },
    });
    liveWorkflowsTriggered += 1;
  }

  return {
    radarSourcesChecked: radarSources.length,
    newDocuments,
    liveWorkflowsTriggered,
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Health & platform status endpoint
    if (url.pathname === "/api/health" && request.method === "GET") {
      return jsonResponse(
        {
          ok: true,
          environment: env.ENVIRONMENT ?? "development",
          sourcesConfigured: SOURCE_CATALOG.length,
          openRouterConfigured: isOpenRouterConfigured(env),
          workersAiBound: Boolean(env.AI),
          vectorizeBound: Boolean(env.VECTOR_INDEX),
        },
        200,
        "no-store"
      );
    }

    // Read-only precomputed edition endpoint (zero LLM calls per reader)
    if (url.pathname === "/api/edition" && request.method === "GET") {
      const edition =
        (await getLatestEditionSnapshot(env)) ??
        (isDemoFallbackAllowed(env) ? DEMO_EDITION_SNAPSHOT : null);
      if (!edition) {
        return jsonResponse(
          { error: "edition_unavailable", message: "Todavía no hay ninguna edición publicada" },
          503,
          "no-store"
        );
      }
      return jsonResponse(edition, 200, "public, max-age=60, stale-while-revalidate=300");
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

    // Protected admin endpoint to trigger an on-demand edition workflow run
    if (url.pathname === "/api/admin/run-edition" && request.method === "POST") {
      if (!(await isAuthorizedAdmin(request, env))) {
        return jsonResponse({ error: "No autorizado" }, 401, "no-store");
      }
      const instance = await env.EDITION_WORKFLOW.create({
        params: {
          trigger: "manual",
          startedAt: new Date().toISOString(),
        },
      });
      return jsonResponse(
        {
          ok: true,
          workflowInstanceId: instance.id,
          statusUrl: `/api/admin/workflows/${instance.id}`,
        },
        202,
        "no-store"
      );
    }

    // Protected admin endpoint to inspect a Workflow execution status & output
    if (url.pathname.startsWith("/api/admin/workflows/") && request.method === "GET") {
      if (!(await isAuthorizedAdmin(request, env))) {
        return jsonResponse({ error: "No autorizado" }, 401, "no-store");
      }
      const instanceId = decodeURIComponent(url.pathname.slice("/api/admin/workflows/".length));
      const instance = await env.EDITION_WORKFLOW.get(instanceId);
      const status = await instance.status();
      return jsonResponse({ id: instanceId, ...status }, 200, "no-store");
    }

    // Protected admin endpoint to reset local editorial state and re-run cleanly
    if (url.pathname === "/api/admin/reset" && request.method === "POST") {
      if (!(await isAuthorizedAdmin(request, env))) {
        return jsonResponse({ error: "No autorizado" }, 401, "no-store");
      }
      await resetLocalEditorialState(env);
      return jsonResponse({ ok: true, message: "Estado editorial reiniciado (documentos listos para reprocesar)" }, 200, "no-store");
    }

    // Protected admin endpoint to trigger a fast radar tick
    if (url.pathname === "/api/admin/run-radar" && request.method === "POST") {
      if (!(await isAuthorizedAdmin(request, env))) {
        return jsonResponse({ error: "No autorizado" }, 401, "no-store");
      }
      const result = await runFastRadarTick(env);
      return jsonResponse({ ok: true, ...result }, 200, "no-store");
    }

    // Serve PWA static assets from public/
    return env.ASSETS.fetch(request);
  },

  /**
   * 3-speed Cron dispatcher (§7):
   * - Runs every 3 minutes: always executes the zero-LLM fast radar + live event checks.
   * - On minutes :00 and :30: launches the full durable EditionWorkflow.
   */
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const now = new Date(controller.scheduledTime);
    const minute = now.getUTCMinutes();

    ctx.waitUntil(
      (async () => {
        const radar = await runFastRadarTick(env);
        console.log(
          JSON.stringify({
            event: "cron_radar_tick",
            cron: controller.cron,
            scheduledAt: now.toISOString(),
            ...radar,
          })
        );

        // Full edition run every 30 minutes (:00 and :30)
        if (minute % 30 < 3) {
          const instance = await env.EDITION_WORKFLOW.create({
            params: {
              trigger: "cron",
              startedAt: now.toISOString(),
            },
          });
          console.log(
            JSON.stringify({
              event: "cron_edition_workflow_started",
              instanceId: instance.id,
              scheduledAt: now.toISOString(),
            })
          );
        }
      })()
    );
  },
} satisfies ExportedHandler<Env>;

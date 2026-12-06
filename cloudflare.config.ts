import { bindings, defineConfig, exports, triggers } from "cf/config";

export default defineConfig(({ mode }) => ({
  worker: {
    name: "cerocero",
    entrypoint: "./src/index.ts",
    compatibilityDate: "2026-11-26",
    compatibilityFlags: ["nodejs_compat"],

    // Custom domains on the cerocero.org zone (Cloudflare creates the DNS records and certificates).
    // Only applied when deploying to production.
    domains: mode === "production" ? ["cerocero.org", "www.cerocero.org"] : [],

    // Workers Static Assets: Vite serves root index.html + public/, routing /api/* and the shareable
    // story pages (/historia/<id>, Open Graph metadata for social networks) to the Worker first
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*", "/historia/*"],
    },

    // Workers Logs & Traces enabled per Cloudflare best practices
    observability: {
      enabled: true,
      logs: {
        enabled: true,
        invocationLogs: true,
      },
      traces: {
        enabled: true,
      },
    },

    // Scheduler (§7): runs every 3 min for the zero-LLM radar, launching the full EditionWorkflow
    // at EDITION_HOURS (default 7, 15 and 23 h Europe/Madrid) and live updates if LIVE_UPDATES=1.
    // Paused in production unless CLOUDFLARE_ENABLE_CRON=1: on Workers Free the pipeline cannot run
    // (50 subrequests / 10 ms CPU per Workflow step), so the cron would only fail every 3 minutes.
    // An empty list removes the schedule from the deployed Worker.
    triggers:
      mode !== "production" || process.env.CLOUDFLARE_ENABLE_CRON === "1"
        ? [triggers.scheduled({ schedule: "*/3 * * * *" })]
        : [],

    // Durable Cloudflare Workflows
    exports: {
      EditionWorkflow: exports.workflow({
        name: "edition-workflow",
        limits: { steps: 100 },
      }),
      LiveEventWorkflow: exports.workflow({
        name: "live-event-workflow",
        limits: { steps: 50 },
      }),
    },

    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({
        name: "cerocero-db",
        id:
          mode === "production"
            ? process.env.CLOUDFLARE_D1_ID
            : "00000000-0000-4000-8000-000000000001",
      }),
      // R2 is optional in production (enable it in the dashboard, then deploy with CLOUDFLARE_USE_R2=1).
      // Without it, original texts are kept in D1 for a week. Local dev always simulates it.
      ...(mode !== "production" || process.env.CLOUDFLARE_USE_R2 === "1"
        ? { RAW_DOCS: bindings.r2({ name: "cerocero-docs" }) }
        : {}),
      // Provisioned on the first deploy; scripts/deploy.mjs passes its ID afterwards so a retried
      // deploy reuses it instead of trying to create it again
      EDITION_KV: bindings.kv(
        mode === "production" && process.env.CLOUDFLARE_KV_ID ? { id: process.env.CLOUDFLARE_KV_ID } : {}
      ),
      EDITION_WORKFLOW: bindings.workflow({
        name: "edition-workflow",
        worker: "cerocero",
        exportName: "EditionWorkflow",
      }),
      LIVE_EVENT_WORKFLOW: bindings.workflow({
        name: "live-event-workflow",
        worker: "cerocero",
        exportName: "LiveEventWorkflow",
      }),

      // Remote-only AI & Vectorize bindings enabled in production (keeps local `cf dev` working offline)
      ...(mode === "production"
        ? {
            AI: bindings.ai(),
            VECTOR_INDEX: bindings.vectorize({ name: "cerocero-events" }),
          }
        : {}),

      ENVIRONMENT: bindings.text(mode ?? "development"),
      // LLM routes per task: ordered fallback chain of «provider:model» (see src/adapters/llm/config.ts)
      LLM_EXTRACTION: bindings.text("openrouter:deepseek/deepseek-v4.1-flash-1017, openrouter:openai/gpt-5-mini"),
      LLM_DRAFTING: bindings.text("openrouter:anthropic/claude-sonnet-5.5, openrouter:google/gemini-3-flash-preview"),
      // Provider credentials
      OPENROUTER_API_KEY: bindings.secret(),
      ADMIN_TOKEN: bindings.secret(),
    },
  },
}));

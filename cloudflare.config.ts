import { bindings, defineConfig, exports, triggers } from "cf/config";

export default defineConfig(({ mode }) => ({
  worker: {
    name: "neutral-news",
    entrypoint: "./src/index.ts",
    compatibilityDate: "2026-11-26",
    compatibilityFlags: ["nodejs_compat"],

    // Workers Static Assets: Vite serves root index.html + public/, routing /api/* to the Worker first
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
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

    // 3-speed Cron dispatcher (§7): runs every 3 min for zero-LLM radar & live checks,
    // launching full EditionWorkflow on :00 and :30.
    triggers: [triggers.scheduled({ schedule: "*/3 * * * *" })],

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
        name: "neutral-news-db",
        id:
          mode === "production"
            ? process.env.CLOUDFLARE_D1_ID
            : "00000000-0000-4000-8000-000000000001",
      }),
      RAW_DOCS: bindings.r2({ name: "neutral-news-docs" }),
      EDITION_KV: bindings.kv({}),
      EDITION_WORKFLOW: bindings.workflow({
        name: "edition-workflow",
        worker: "neutral-news",
        exportName: "EditionWorkflow",
      }),
      LIVE_EVENT_WORKFLOW: bindings.workflow({
        name: "live-event-workflow",
        worker: "neutral-news",
        exportName: "LiveEventWorkflow",
      }),

      // Remote-only AI & Vectorize bindings enabled in production (keeps local `cf dev` working offline)
      ...(mode === "production"
        ? {
            AI: bindings.ai(),
            VECTOR_INDEX: bindings.vectorize({ name: "neutral-news-events" }),
          }
        : {}),

      ENVIRONMENT: bindings.text(mode ?? "development"),
      OPENROUTER_EXTRACTION_MODEL: bindings.text("google/gemini-2.5-flash"),
      OPENROUTER_EXTRACTION_FALLBACK: bindings.text("openai/gpt-5-mini"),
      OPENROUTER_DRAFTING_MODEL: bindings.text("anthropic/claude-sonnet-5.5"),
      OPENROUTER_DRAFTING_FALLBACK: bindings.text("google/gemini-3-flash-preview"),
      OPENROUTER_API_KEY: bindings.secret(),
      ADMIN_TOKEN: bindings.secret(),
    },
  },
}));

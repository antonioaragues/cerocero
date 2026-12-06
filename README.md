<p align="center">
  <a href="https://cerocero.org"><img src="docs/logo.svg" alt="cerocero" width="420"></a>
</p>

<h3 align="center">Verified news, claim by claim</h3>

<p align="center">
  Confirmed facts, attributed statements and open questions,<br>
  with every claim linked to its source.
</p>

<p align="center">
  <a href="https://cerocero.org"><b>cerocero.org</b></a>
  ·
  <a href="ESPECIFICACIONES.md">Specification</a>
  ·
  <a href="ROADMAP.md">Roadmap</a>
</p>

<p align="center">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white">
  <img alt="Runs on Cloudflare" src="https://img.shields.io/badge/runs_on-Cloudflare-f38020?logo=cloudflare&logoColor=white">
  <img alt="Runs on Node 24" src="https://img.shields.io/badge/runs_on-Node_24-5fa04e?logo=nodedotjs&logoColor=white">
  <img alt="Runs on Docker" src="https://img.shields.io/badge/runs_on-Docker-2496ed?logo=docker&logoColor=white">
  <img alt="PWA" src="https://img.shields.io/badge/PWA-installable-10172a">
</p>

---

**cerocero** is a finite, Spanish-language news front page. It doesn't promise neutrality: it helps readers tell apart what is documented, who says what, and what is still unknown. Every claim links to the literal passage of the source that backs it.

The specification and roadmap ([ESPECIFICACIONES.md](ESPECIFICACIONES.md), [ROADMAP.md](ROADMAP.md)) are written in Spanish, as is everything the reader sees.

## Principles

- **The LLM doesn't decide what is true.** It extracts claims, classifies them and writes. The status of each claim is set by explicit rules from the evidence.
- **Every claim has a verifiable quote.** If the literal passage can't be found in the original document, the claim is dropped.
- **Each claim is assessed on its own.** One story can hold confirmed facts and open questions at the same time.
- **Outlets are not labelled.** Differences in framing show up in each disputed claim, with every version attributed and linked.

| Status | When | How it's written |
|---|---|---|
| 🟢 **Confirmed** · *Confirmado* | One competent primary source, or two independent first-hand reports | Stated as fact |
| 🔵 **Attributed** · *Según* | A single source, or only reproductions | “According to X…” |
| 🟠 **Disputed** · *En disputa* | Incompatible versions across sources | Each version, attributed and linked |
| ⚪ **Open** · *Abierto* | A relevant question with no evidence that answers it | “It is not known…” |

Headlines and standfirsts only state what is confirmed. Evidence levels, denials, corrections and the importance score are covered in the specification.

## Contents

- [How it works](#how-it-works)
- [Architecture](#architecture)
- [Local development](#local-development)
- [Deployment](#deployment)
- [Project structure](#project-structure)

## How it works

```mermaid
flowchart TB
  subgraph input [Input]
    direction LR
    F[Feeds] --> I[Ingest] --> A[Clustering]
  end
  subgraph checking [Checking]
    direction LR
    E[Extraction] --> V[Literal check] --> C[Reconciliation] --> R[Rules]
  end
  subgraph output [Output]
    direction LR
    D[Drafting] --> P[Publishing] --> W((Front page))
  end
  input --> checking --> output
```

| Step | What it does | LLM? |
|---|---|---|
| Ingest | Conditional fetch (ETag) of the catalogue feeds; drops anything older than 36 h | No |
| Clustering | Groups new documents into concrete events against the active ones, also by semantic similarity when embeddings are available | Yes, fast |
| Extraction | Atomic claims, each with its literal passage in the original language | Yes, fast |
| Literal check | Drops every claim whose passage doesn't appear in the document | No |
| Reconciliation | Merges equivalent claims from different outlets so they corroborate each other | Yes, fast (only says what matches) |
| Rules | Status of each claim (§3.2), substantial updates and importance (§3.5) | No |
| Drafting | Headline, standfirst and body, only for what changed | Yes, quality |
| Publishing | JSON snapshot to the key-value store (reads) and blob storage (history) | No |

Readers never trigger an LLM call: the front page is a precomputed snapshot.

### Schedule

A scheduler tick runs every 3 minutes ([src/schedule.ts](src/schedule.ts)):

- **Always:** an LLM-free radar over fast sources (news agencies, AEMET, La Moncloa, RTVE, SER, BBC).
- **At `EDITION_HOURS`:** a full edition with every source. By default at 7:00, 15:00 and 23:00 in `EDITION_TIMEZONE` (`Europe/Madrid`); no editions overnight. For example, `EDITION_HOURS=7,11,15,19,23` gives one edition every 4 hours.
- **Other ticks, only with `LIVE_UPDATES=1`:** a focused update if there is a “live” event. Live mode switches itself off after about 75 minutes without news. It's off by default because every update spends model calls.

An open front page checks for a new edition every 2 minutes (`ETag` / 304). If the reader is at the top it applies it; if they're reading, it shows a discreet notice.

## Architecture

The core (pipeline, verification rules, edition building, HTTP API and background jobs) doesn't depend on any platform. It talks to the outside world through the interfaces in [src/ports/](src/ports/), and each runtime provides them through adapters:

| Port | Cloudflare | Node / Docker |
|---|---|---|
| Database | D1 | SQLite (`node:sqlite`) or libSQL/Turso |
| Key-value | KV | Table in the same database |
| Original texts | R2 (optional; otherwise 7 days in D1) | Filesystem, or the database with `BLOB_STORE=none` |
| Embeddings | Workers AI (`bge-m3`) | Any `/embeddings` provider via `EMBEDDINGS` (optional) |
| Vector index | Vectorize | Table in the same database |
| Durable jobs | Workflows | In-process steps with retries, persisted in the database |
| Scheduler | Cron Triggers | In-process timer (`ENABLE_SCHEDULER=1`) |
| HTTP | Worker + Static Assets | `node:http` server |

LLM calls go through a per-task model router with fallback chains, independent of the runtime: OpenRouter, OpenAI, Amazon Bedrock or any OpenAI-compatible endpoint. Without embeddings, clustering relies on recent events only. The same migrations ([migrations/](migrations/)) apply to D1, SQLite and libSQL.

## Local development

Requirements: Node.js 24.

```bash
npm install
```

**Just the demo** (all sections, the rest of the day and the story pages, with no keys and no scheduler, on an empty database in `data/demo/`):

```bash
npm run demo
```

The site is at `http://localhost:8788`.

**Node** (single process, data in `./data`):

```bash
cp .env.example .env
```

```bash
npm run node:dev
```

The site is at `http://localhost:8787`. `node:dev` sets `ENVIRONMENT=development` (demo edition, admin without a token) and reloads on code changes.

**Cloudflare** (local emulation of D1, KV, R2 and Workflows):

```bash
cp .dev.vars.example .dev.vars
```

```bash
npm run db:migrate:local
```

```bash
npm run dev
```

The site is at `http://localhost:5173`.

Fill in `OPENROUTER_API_KEY` (or another provider's key, see below). Without a key, the API serves a demo edition marked as such, and only in development.

Checks (types and tests):

```bash
npm run check
```

### LLM providers

Models are chosen per task with `LLM_EXTRACTION` and `LLM_DRAFTING`: a comma-separated fallback chain of `provider:model`, for example `openrouter:deepseek/deepseek-v4.1-flash-1017, openai:gpt-5-mini`. If a provider fails, the next one is tried. The legacy `OPENROUTER_*_MODEL` and `OPENROUTER_*_FALLBACK` variables are still read when the new ones are missing.

- `openrouter`: `OPENROUTER_API_KEY`.
- `openai`: `OPENAI_API_KEY` (and `OPENAI_BASE_URL` behind a proxy).
- `bedrock` (Amazon Bedrock, Converse API): `BEDROCK_REGION` (or `AWS_REGION`) and either a Bedrock API key in `AWS_BEARER_TOKEN_BEDROCK` or AWS credentials (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and, if temporary, `AWS_SESSION_TOKEN`). The model is the model id or inference profile, for example `bedrock:eu.anthropic.claude-haiku-4-5-v1:0`. JSON output is requested through a forced tool; for models without tools, set `BEDROCK_JSON_MODE=prompt`. Optional: `BEDROCK_MAX_TOKENS` (4096) and `BEDROCK_ENDPOINT`. Bedrock doesn't report cost: add its prices to `LLM_PRICES`.
- Any other OpenAI-compatible endpoint (Groq, Together, Azure, vLLM, Ollama…): use any name in the chain and define `LLM_PROVIDER_<NAME>_BASE_URL` and, if needed, `_API_KEY`. Optional: `_API_KEY_HEADER` (Azure uses `api-key`) and `_JSON_MODE` (`json_schema` by default, `json_object`, or `none` for servers that don't enforce schemas). Example: `groq:llama-3.3-70b-versatile` with `LLM_PROVIDER_GROQ_BASE_URL=https://api.groq.com/openai/v1`.

**Usage and cost.** Every call, failed ones included, is stored in the `llm_calls` table (task, provider, model, tokens, cost, latency) for 90 days. OpenRouter reports the real cost of each call; for the rest, set prices in `LLM_PRICES` (USD per million tokens), for example `{"openai:gpt-5-mini": {"input": 0.25, "output": 2}}`. Summary by task, provider and model:

```bash
curl -H "Authorization: Bearer $ADMIN_TOKEN" "https://cerocero.org/api/admin/llm-usage?hours=24"
```

On Cloudflare, new provider variables go in `env` in `cloudflare.config.ts` (plain text) and keys go as secrets in `.prod.vars`.

**Comparing providers** on real, already-ingested documents (the same extraction as in production: valid responses, claims with a verified literal quote, latency and cost):

```bash
npm run llm:benchmark -- --model openrouter:deepseek/deepseek-v4.1-flash-1017 --model openai:gpt-5-mini --docs 20
```

Without `--yes` it only shows which documents and models it would use; with `--yes` it makes the calls and saves the report in `data/benchmarks/`.

### API

To trigger an edition without waiting for the scheduler (local Cloudflare example; on Node use port 8787):

```bash
curl -X POST -H "Authorization: Bearer dev-local-token" http://localhost:5173/api/admin/run-edition
```

- `GET /api/health`: environment, age of the latest edition and failing feeds.
- `GET /api/edition`: front page snapshot, with `ETag`.
- `POST /api/admin/run-refresh`: focused refresh over the radar.
- `POST /api/admin/run-cron?time=<ISO>`: runs exactly what the scheduler would do at that time. Useful locally, where Vite doesn't fire the cron.
- `GET /api/admin/jobs/<id>`: status and output of a run (also at the legacy `/api/admin/workflows/<id>`).
- `POST /api/admin/republish`: rebuilds and publishes the edition from the database without calling the model (for example, after a manual correction).
- `POST /api/admin/reset`: resets local editorial state (development only).

## Deployment

In both runtimes the scheduler is **off by default**, so a fresh deployment doesn't spend LLM credits until you switch it on. Until the first edition, `/api/edition` returns 503 and the front page says no edition has been published yet; the demo is never served in production. To publish one right away:

```bash
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" https://<your-domain>/api/admin/run-edition
```

**Rough cost per edition:** one clustering call, extractions and reconciliations with the fast model (at most 26 groups of 4 documents, about 100 extractions) and up to 24 drafts with the quality model. With several hours between editions, it usually hits those caps.

### Node or Docker

One Node 24 process serves the API and the PWA and, if enabled, runs the scheduler. Node runs the TypeScript directly, with no build step. Data goes to `DATA_DIR`: a SQLite file (database, key-value and job state) and a directory with the original texts.

With Docker, on any server:

```bash
cp .env.example .env
```

```bash
docker compose up -d --build
```

Without Docker:

```bash
npm ci && npm run node:start
```

- **Scheduler:** set `ENABLE_SCHEDULER=1` in `.env`. Each job step's result is stored in the database: if the process restarts mid-edition, it resumes on startup and skips the steps already done (unless the edition is more than 2 hours old; then it's marked as interrupted).
- **No persistent disk** (Cloud Run, containers without a volume): use libSQL/Turso with `DATABASE_URL=libsql://…` and `DATABASE_AUTH_TOKEN`, plus `BLOB_STORE=none` so original texts go to the database.
- **Semantic clustering:** with `EMBEDDINGS=openai:text-embedding-3-small` (or any `provider:model` with an `/embeddings` endpoint, for example `ollama:bge-m3`), events are compared by similarity, with the vector index stored in the same database.
- **Backups:** the data volume (`cerocero.sqlite` and `blobs/`) is all you need. For continuous backups to S3/R2, Litestream works with this SQLite file.

### Cloudflare

1. Log in to the Cloudflare CLI (once):

   ```bash
   npx cf auth login
   ```

2. Create the production secrets file and fill it in. Put a monthly spending cap on the LLM provider key.

   ```bash
   cp .prod.vars.example .prod.vars
   ```

3. Check that everything compiles and the bindings resolve, without uploading anything:

   ```bash
   npm run deploy:check
   ```

4. Deploy:

   ```bash
   npm run deploy
   ```

[scripts/deploy.mjs](scripts/deploy.mjs) creates the D1 database if missing, applies pending migrations and creates the Vectorize index (`bge-m3`, 1024 dimensions, cosine). Then it deploys the Worker with its secrets. The KV namespace is created on the first deployment and reused afterwards. The script is safe to rerun.

- **Domain:** the Worker is published on the domains in the `domains` field of `cloudflare.config.ts` (`cerocero.org` and `www.cerocero.org`). With the zone in the same Cloudflare account, the deployment creates the DNS records and certificates.
- **Scheduler:** needs the Workers Paid plan (about 5 USD a month), because on Workers Free each Workflow step only allows 50 subrequests and 10 ms of CPU. Once on Paid, enable it with `CLOUDFLARE_ENABLE_CRON=1 npm run deploy`.
- **R2 is optional.** Without R2, each document's original text, used as the reference for the literal check, is kept in D1 for 7 days; verified quotes are always kept. If you enable R2 in the Cloudflare dashboard, original texts and the edition history move there with `CLOUDFLARE_USE_R2=1 npm run deploy`.

## Project structure

```
src/pipeline/            Stages: ingest, cluster, extract, reconcile, draft, publish
src/verification/        Deterministic rules: statuses, importance, literal quote
src/edition/             Front page ranking and snapshot building
src/sources/             Source catalogue and RSS/Atom parser
src/llm/                 Prompts and semantic search
src/jobs/                Jobs: edition, refresh and scheduler tick, as retryable steps
src/schedule.ts          What each scheduler tick does
src/http/api.ts          Read and admin API, portable (standard Request/Response)
src/ports/               Core interfaces: database, key-value, blobs, vectors, LLM, jobs
src/adapters/cloudflare/ D1, KV, R2, Vectorize and Workers AI; Workflows and Cron Triggers
src/adapters/node/       Node 24: SQLite (node:sqlite), files, scheduler, HTTP server, benchmark
src/adapters/sql/        On any SQL database: key-value, durable jobs, vector index
src/adapters/libsql/     libSQL/Turso over HTTP (no disk)
src/adapters/inline/     In-process step runner with retries (for non-Cloudflare runtimes)
src/adapters/llm/        Per-task model router and providers
src/index.ts             Cloudflare Worker entry point: thin layer over the API, jobs and cron
public/                  PWA: app.js, styles, service worker, icons, self-hosted fonts
migrations/              Database schema (D1, SQLite and libSQL)
docs/                    README assets
```

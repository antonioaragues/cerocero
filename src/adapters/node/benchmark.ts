/**
 * Compares LLM providers on real documents already ingested by this Node instance.
 *
 *   npm run llm:benchmark -- --model openrouter:deepseek/deepseek-v4.1-flash-1017 --model openai:gpt-5-mini --docs 20
 *   npm run llm:benchmark -- … --yes        # actually calls the models (spends credits)
 *
 * Without --yes it only lists the documents and models (no calls). Credentials and prices come
 * from the same variables as the app (.env). The report is also saved under DATA_DIR/benchmarks.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { LlmCallRecord } from "../../ports/llm.ts";
import { createLlmClientFromVars } from "../llm/config.ts";
import { libsqlDatabase } from "../libsql/http.ts";
import { getDocumentRawText } from "../../db/repository.ts";
import { formatBenchmark, runExtractionBenchmark, type BenchmarkCandidate, type BenchmarkDocument } from "../../llm/benchmark.ts";
import type { NodeConfig } from "./context.ts";
import { fileBlobStore } from "./stores.ts";
import { openSqlite, sqliteDatabase } from "./sqlite.ts";

const { values } = parseArgs({
  options: {
    model: { type: "string", multiple: true },
    docs: { type: "string", default: "15" },
    yes: { type: "boolean", default: false },
  },
});

const config = process.env as NodeConfig;
const models = values.model ?? [];
const docCount = Math.max(1, Math.min(200, Number(values.docs) || 15));
if (models.length === 0) {
  console.error("Indica al menos un modelo: --model proveedor:modelo (repetible)");
  process.exit(1);
}

const dataDir = resolve(config.DATA_DIR ?? join(process.cwd(), "data"));
const db = config.DATABASE_URL
  ? libsqlDatabase({ url: config.DATABASE_URL, authToken: config.DATABASE_AUTH_TOKEN })
  : sqliteDatabase(openSqlite(join(dataDir, "cerocero.sqlite")));
const blobs = config.BLOB_STORE === "none" ? undefined : fileBlobStore(join(dataDir, "blobs"));

// Recent documents with substantial text, spread across sources
const rows = await db
  .prepare(
    `SELECT d.id, d.blob_key, d.title, d.summary, d.url, d.detected_origin,
            s.name AS source_name, s.kind AS source_kind, s.default_level
     FROM documents d JOIN sources s ON s.id = d.source_id
     ORDER BY d.fetched_at DESC LIMIT ?`
  )
  .bind(docCount * 4)
  .all<{ id: string; blob_key: string | null; title: string; summary: string | null; url: string; detected_origin: string | null; source_name: string; source_kind: string; default_level: string }>();

const documents: BenchmarkDocument[] = [];
const perSource = new Map<string, number>();
for (const row of rows.results ?? []) {
  if (documents.length >= docCount) break;
  if ((perSource.get(row.source_name) ?? 0) >= 2) continue;
  const rawText = await getDocumentRawText({ db, blobs }, row);
  if (rawText.length < 400) continue;
  perSource.set(row.source_name, (perSource.get(row.source_name) ?? 0) + 1);
  documents.push({ ...row, rawText });
}

console.log(`Documentos: ${documents.length} · Modelos: ${models.join(" | ")}`);
if (documents.length === 0) {
  console.error("No hay documentos con texto suficiente. Ingiere fuentes antes (p. ej. /api/admin/run-radar).");
  process.exit(1);
}
if (!values.yes) {
  for (const d of documents) console.log(`  · ${d.source_name}: ${d.title.slice(0, 90)}`);
  console.log(`\nSe harían ${documents.length * models.length} llamadas de extracción. Repite con --yes para ejecutarlas.`);
  process.exit(0);
}

const candidates: BenchmarkCandidate[] = models.map((model) => {
  const calls: LlmCallRecord[] = [];
  const llm = createLlmClientFromVars({ ...config, LLM_EXTRACTION: model, LLM_DRAFTING: model }, { onCall: (c) => void calls.push(c) });
  if (!llm.isConfigured()) {
    console.error(`Sin credenciales para ${model}; revisa .env`);
    process.exit(1);
  }
  return { label: model, llm, calls };
});

const results = await runExtractionBenchmark(documents, candidates);
console.log("\n" + formatBenchmark(results));
for (const r of results.filter((x) => x.errors.length)) {
  console.log(`\nErrores de ${r.label}:\n  ${r.errors.slice(0, 5).join("\n  ")}`);
}

const dir = join(dataDir, "benchmarks");
mkdirSync(dir, { recursive: true });
const file = join(dir, `extraccion-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), documents: documents.map((d) => ({ id: d.id, source: d.source_name, title: d.title })), results }, null, 2));
console.log(`\nInforme: ${file}`);

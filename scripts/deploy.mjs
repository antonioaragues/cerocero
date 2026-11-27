#!/usr/bin/env node
/**
 * One-command production deploy for Cloudflare (see README «Despliegue»).
 *
 *   1. Checks the `cf` CLI is logged in.
 *   2. Finds (or creates) the D1 database and applies pending migrations remotely.
 *   3. Finds (or creates) the Vectorize index used for semantic clustering (bge-m3, 1024 dims).
 *   4. Deploys the Worker (KV namespace and R2 bucket are provisioned automatically), uploading
 *      secrets from .prod.vars when that file exists.
 *
 * Flags: --dry-run (build and check, no changes)  --skip-migrations
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const D1_NAME = "neutral-news-db";
const KV_TITLE = "neutral-news-edition-kv";
const VECTORIZE_NAME = "neutral-news-events";
const VECTORIZE_DIMENSIONS = 1024; // @cf/baai/bge-m3
const SECRETS_FILE = ".prod.vars";
const REQUIRED_SECRETS = ["OPENROUTER_API_KEY", "ADMIN_TOKEN"];

const args = new Set(process.argv.slice(2));
const dryRun = args.has("--dry-run");
const skipMigrations = args.has("--skip-migrations");

function cf(cfArgs, { capture = true, env = process.env } = {}) {
  const res = spawnSync("npx", ["cf", ...cfArgs], {
    encoding: "utf8",
    stdio: capture ? ["inherit", "pipe", "pipe"] : "inherit",
    env,
  });
  return { ok: res.status === 0, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

function step(message) {
  console.log(`\n→ ${message}`);
}

/** Finds the first object (at any depth) whose `name` matches, in a JSON CLI output. */
function findByName(stdout, name) {
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    const start = stdout.search(/[[{]/);
    if (start === -1) return null;
    try {
      parsed = JSON.parse(stdout.slice(start));
    } catch {
      return null;
    }
  }
  const stack = [parsed];
  while (stack.length) {
    const node = stack.pop();
    if (Array.isArray(node)) stack.push(...node);
    else if (node && typeof node === "object") {
      if (node.name === name) return node;
      stack.push(...Object.values(node));
    }
  }
  return null;
}

function readSecretsFile() {
  if (!existsSync(SECRETS_FILE)) return null;
  const keys = new Set();
  for (const line of readFileSync(SECRETS_FILE, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+)\s*$/);
    if (m && !m[2].includes("replace-me")) keys.add(m[1]);
  }
  return keys;
}

// 1. Authentication
step("Comprobando la sesión de la CLI de Cloudflare");
const who = cf(["auth", "whoami"]);
const authenticated = who.stdout.includes('"authenticated": true');
if (!authenticated && !dryRun) {
  fail("No hay sesión iniciada. Ejecuta `npx cf auth login` y vuelve a lanzar `npm run deploy`.");
}
console.log(authenticated ? "  Sesión iniciada." : "  Sin sesión: se omiten las comprobaciones remotas (dry-run).");

// 2. D1
step(`Base de datos D1 «${D1_NAME}»`);
let db = authenticated ? findByName(cf(["d1", "list", "--name", D1_NAME]).stdout, D1_NAME) : null;
if (!authenticated) {
  console.log("  Omitido.");
} else if (!db) {
  if (dryRun) {
    console.log("  No existe; se crearía (dry-run).");
  } else {
    const created = cf(["d1", "create", "--name", D1_NAME, "--primary-location-hint", "weur"]);
    if (!created.ok) fail(`No se pudo crear la base de datos:\n${created.stderr || created.stdout}`);
    db = findByName(created.stdout, D1_NAME);
    console.log("  Creada.");
  }
}
const d1Id = db?.uuid ?? db?.id;
if (db && !d1Id) fail("No se pudo leer el ID de la base de datos D1.");
if (d1Id) console.log("  Lista.");

if (d1Id && !skipMigrations && !dryRun) {
  step("Aplicando migraciones pendientes en D1 (remoto)");
  const migrated = cf(["d1", "migrations", "apply", d1Id], { capture: false });
  if (!migrated.ok) fail("Las migraciones han fallado; no se despliega.");
}

// 3. Vectorize
step(`Índice Vectorize «${VECTORIZE_NAME}»`);
const index = authenticated ? findByName(cf(["vectorize", "list"]).stdout, VECTORIZE_NAME) : null;
if (!authenticated) {
  console.log("  Omitido.");
} else if (index) {
  console.log("  Listo.");
} else if (dryRun) {
  console.log("  No existe; se crearía (dry-run).");
} else {
  const created = cf([
    "vectorize",
    "create",
    "--name",
    VECTORIZE_NAME,
    "--index-config-dimensions",
    String(VECTORIZE_DIMENSIONS),
    "--index-config-metric",
    "cosine",
    "--description",
    "Acontecimientos activos (bge-m3) para la agrupación semántica",
  ]);
  if (!created.ok) fail(`No se pudo crear el índice Vectorize:\n${created.stderr || created.stdout}`);
  console.log("  Creado.");
}

// 3b. KV (created automatically on the first deploy; reused afterwards)
step(`Espacio KV «${KV_TITLE}»`);
let kvId = null;
if (authenticated) {
  const out = cf(["kv", "namespaces", "list"]).stdout;
  try {
    const start = out.search(/[[{]/);
    const parsed = JSON.parse(out.slice(start));
    const stack = [parsed];
    while (stack.length && !kvId) {
      const node = stack.pop();
      if (Array.isArray(node)) stack.push(...node);
      else if (node && typeof node === "object") {
        if (node.title === KV_TITLE && node.id) kvId = node.id;
        else stack.push(...Object.values(node));
      }
    }
  } catch {
    // Not found or unreadable: the deploy provisions it
  }
}
console.log(kvId ? "  Existe; se reutiliza." : "  Se creará en el despliegue.");

// 4. Secrets + deploy
step("Secretos");
const secretKeys = readSecretsFile();
const deployArgs = ["deploy"];
if (secretKeys) {
  const missing = REQUIRED_SECRETS.filter((k) => !secretKeys.has(k));
  if (missing.length) fail(`Faltan en ${SECRETS_FILE}: ${missing.join(", ")}`);
  deployArgs.push("--secrets-file", SECRETS_FILE);
  console.log(`  Se subirán desde ${SECRETS_FILE}: ${[...secretKeys].join(", ")}`);
} else {
  console.log(
    `  No hay ${SECRETS_FILE}; se mantienen los secretos ya configurados en el Worker.\n` +
      `  (Primera vez: copia .prod.vars.example a ${SECRETS_FILE} y rellénalo.)`
  );
}
if (dryRun) deployArgs.push("--dry-run");

step("Cron");
console.log(
  process.env.CLOUDFLARE_ENABLE_CRON === "1"
    ? "  Activado: radar cada 3 min y ediciones automáticas (requiere Workers Paid)."
    : "  En pausa. Actívalo con CLOUDFLARE_ENABLE_CRON=1 npm run deploy (requiere Workers Paid)."
);

step(dryRun ? "Build y comprobaciones (sin subir nada)" : "Desplegando el Worker");
const deployed = cf(deployArgs, {
  capture: false,
  env: {
    ...process.env,
    ...(d1Id ? { CLOUDFLARE_D1_ID: d1Id } : {}),
    ...(kvId ? { CLOUDFLARE_KV_ID: kvId } : {}),
  },
});
if (!deployed.ok) fail("El despliegue ha fallado.");

console.log(
  dryRun
    ? "\n✓ Dry-run correcto."
    : `\n✓ Desplegado. El cron publicará la primera edición en la próxima media hora.\n` +
        `  Para no esperar:  curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" https://<tu-worker>/api/admin/run-edition`
);

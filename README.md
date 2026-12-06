<p align="center">
  <a href="https://cerocero.org"><img src="docs/logo.svg" alt="cerocero" width="420"></a>
</p>

<h3 align="center">Actualidad verificada</h3>

<p align="center">
  Hechos confirmados, declaraciones atribuidas y cuestiones abiertas,<br>
  con cada afirmación enlazada a su fuente.
</p>

<p align="center">
  <a href="https://cerocero.org"><b>cerocero.org</b></a>
  ·
  <a href="ESPECIFICACIONES.md">Especificación</a>
  ·
  <a href="ROADMAP.md">Hoja de ruta</a>
</p>

<p align="center">
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare-Workers-f38020?logo=cloudflare&logoColor=white">
  <img alt="Node 24" src="https://img.shields.io/badge/Node-24-5fa04e?logo=nodedotjs&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white">
  <img alt="PWA" src="https://img.shields.io/badge/PWA-instalable-10172a">
</p>

---

**cerocero** es una portada finita de noticias en español. No promete neutralidad: ayuda a distinguir qué está documentado, qué dice cada cual y qué sigue sin saberse. Cada afirmación enlaza al fragmento literal de la fuente que la sustenta.

## Principios

- **El LLM no decide qué es verdad.** Extrae afirmaciones, las clasifica y redacta. El estado de cada afirmación lo fijan reglas explícitas a partir de las pruebas.
- **Toda afirmación tiene una cita verificable.** Si el fragmento literal no aparece en el documento original, la afirmación se descarta.
- **Cada afirmación se evalúa por separado.** Un mismo acontecimiento puede tener a la vez hechos confirmados y cuestiones abiertas.
- **No se etiqueta a los medios.** Las diferencias de enfoque se muestran en cada afirmación en disputa, con las versiones atribuidas y enlazadas.

| Estado | Cuándo | Cómo se cuenta |
|---|---|---|
| 🟢 **Confirmado** | Una prueba primaria competente, o dos fuentes independientes de primera mano | Se afirma |
| 🔵 **Según** | Una sola fuente, o solo reproducciones | «Según X…» |
| 🟠 **En disputa** | Versiones incompatibles entre fuentes | Cada versión, atribuida y enlazada |
| ⚪ **Abierto** | Pregunta relevante sin pruebas que la respondan | «Se desconoce…» |

El titular y la entradilla solo afirman lo confirmado. Los detalles (niveles de prueba, desmentidos, correcciones, importancia) están en [ESPECIFICACIONES.md](ESPECIFICACIONES.md).

## Contenido

- [Cómo funciona](#cómo-funciona)
- [Desarrollo local](#desarrollo-local)
- [Despliegue](#despliegue)
- [Despliegue fuera de Cloudflare (Node o Docker)](#despliegue-fuera-de-cloudflare-node-o-docker)
- [Estructura](#estructura)

## Cómo funciona

Todo funciona sobre Cloudflare: un Worker (API y PWA), dos Workflows duraderos, D1, R2, KV, Vectorize y Workers AI. Los modelos de lenguaje se llaman a través de OpenRouter u otros proveedores. El mismo núcleo corre también en Node o Docker.

```mermaid
flowchart TB
  subgraph entrada [Entrada]
    direction LR
    F[Feeds] --> I[Ingesta] --> A[Agrupación]
  end
  subgraph comprobacion [Comprobación]
    direction LR
    E[Extracción] --> V[Verificación literal] --> C[Conciliación] --> R[Reglas]
  end
  subgraph salida [Salida]
    direction LR
    D[Redacción] --> P[Publicación] --> W((Portada))
  end
  A --> E
  R --> D
```


| Paso | Qué hace | ¿LLM? |
|---|---|---|
| Ingesta | Descarga condicional (ETag) de los feeds del catálogo y descarta lo que tenga más de 36 h | No |
| Agrupación | Agrupa los documentos nuevos en acontecimientos concretos frente a los activos (en producción, además, por similitud semántica en Vectorize) | Sí, rápido |
| Extracción | Afirmaciones atómicas con su fragmento literal en el idioma original | Sí, rápido |
| Verificación literal | Descarta toda afirmación cuyo fragmento no aparezca en el documento | No |
| Conciliación | Une afirmaciones equivalentes de medios distintos para que se corroboren | Sí, rápido (solo dice qué es igual) |
| Reglas | Estado de cada afirmación (§3.2), novedades sustanciales e importancia (§3.5) | No |
| Redacción | Titular, entradilla y cuerpo solo de lo que cambió | Sí, calidad |
| Publicación | Instantánea JSON en KV (lectura) y R2 (histórico) | No |

Calendario del cron, que se ejecuta cada 3 minutos (`src/schedule.ts`):

- **Siempre:** radar sin LLM sobre las fuentes rápidas (agencias, AEMET, La Moncloa, RTVE, SER, BBC).
- **A las horas de `EDITION_HOURS`:** edición completa con todas las fuentes. Por defecto a las 7, 15 y 23 h en `EDITION_TIMEZONE` (`Europe/Madrid`); de madrugada no hay ediciones.
- **Resto de pasadas, solo con `LIVE_UPDATES=1`:** si hay un acontecimiento «en vivo», actualización focalizada. El modo en vivo se apaga solo tras unos 75 minutos sin novedades. Está desactivado por defecto porque cada actualización gasta llamadas al modelo.

Por ejemplo, `EDITION_HOURS=7,11,15,19,23` hace una edición cada 4 horas.

La portada abierta comprueba cada 2 minutos si hay edición nueva (`ETag` / 304). Si el lector está arriba la aplica sola; si está leyendo, muestra un aviso discreto.

## Desarrollo local

Requisitos: Node.js LTS.

```bash
npm install
```

```bash
cp .dev.vars.example .dev.vars
```

```bash
npm run db:migrate:local
```

```bash
npm run dev
```

Rellena `OPENROUTER_API_KEY` en `.dev.vars`. Sin clave, la API sirve una edición de demostración marcada como tal, y solo en desarrollo.

Para ver la edición de demostración aunque tengas ediciones reales en local (todas las secciones, el resto del día y las fichas):

```bash
npm run demo
```

Abre `http://localhost:8788` con una base de datos vacía en `data/demo/`, sin claves y sin planificador.

Los modelos se eligen por tarea con `LLM_EXTRACTION` y `LLM_DRAFTING`: una cadena de respaldo `proveedor:modelo` separada por comas, por ejemplo `openrouter:deepseek/deepseek-v4.1-flash-1017, openai:gpt-5-mini`. Si falla un proveedor se prueba el siguiente. Las variables antiguas `OPENROUTER_*_MODEL` y `OPENROUTER_*_FALLBACK` se siguen leyendo si no están las nuevas.

Proveedores:

- `openrouter`: `OPENROUTER_API_KEY`.
- `openai`: `OPENAI_API_KEY` (y `OPENAI_BASE_URL` si va por un proxy).
- `bedrock` (Amazon Bedrock, API Converse): `BEDROCK_REGION` (o `AWS_REGION`) y una clave de API de Bedrock en `AWS_BEARER_TOKEN_BEDROCK` o credenciales de AWS (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` y, si son temporales, `AWS_SESSION_TOKEN`). El modelo es el id o el perfil de inferencia, por ejemplo `bedrock:eu.anthropic.claude-haiku-4-5-v1:0`. La salida JSON se pide con una herramienta forzada; para modelos sin herramientas, `BEDROCK_JSON_MODE=prompt`. Opcionales: `BEDROCK_MAX_TOKENS` (4096) y `BEDROCK_ENDPOINT`. Bedrock no informa del coste: añade sus precios a `LLM_PRICES`.
- Cualquier otro endpoint compatible con la API de OpenAI (Groq, Together, Azure, vLLM, Ollama…): pon el nombre que quieras en la cadena y define `LLM_PROVIDER_<NOMBRE>_BASE_URL` y, si hace falta, `_API_KEY`. Opcionales: `_API_KEY_HEADER` (Azure usa `api-key`) y `_JSON_MODE` (`json_schema` por defecto, `json_object` o `none` para servidores que no aplican esquemas). Ejemplo: `groq:llama-3.3-70b-versatile` con `LLM_PROVIDER_GROQ_BASE_URL=https://api.groq.com/openai/v1`.

**Uso y coste.** Cada llamada, también las fallidas, se guarda en la tabla `llm_calls` (tarea, proveedor, modelo, tokens, coste, latencia) durante 90 días. OpenRouter informa del coste real de cada llamada; para el resto, define precios en `LLM_PRICES` (USD por millón de tokens), por ejemplo `{"openai:gpt-5-mini": {"input": 0.25, "output": 2}}`. Resumen por tarea, proveedor y modelo:

```bash
curl -H "Authorization: Bearer $ADMIN_TOKEN" "https://cerocero.org/api/admin/llm-usage?hours=24"
```

En Cloudflare, las variables nuevas de proveedor se añaden a `env` en `cloudflare.config.ts` (texto) y las claves como secretos en `.prod.vars`.

Para forzar una edición sin esperar al cron:

```bash
curl -X POST -H "Authorization: Bearer dev-local-token" http://localhost:5173/api/admin/run-edition
```

Endpoints útiles:

- `GET /api/health`: estado del entorno, antigüedad de la última edición y feeds con errores.
- `GET /api/edition`: instantánea de la portada, con `ETag`.
- `POST /api/admin/run-refresh`: refresco focalizado sobre el radar.
- `POST /api/admin/run-cron?time=<ISO>`: ejecuta exactamente lo que haría el cron a esa hora. Sirve para probarlo en local, donde Vite no dispara el cron.
- `GET /api/admin/jobs/<id>`: estado y salida de una ejecución (también responde en la ruta antigua `/api/admin/workflows/<id>`).
- `POST /api/admin/republish`: reconstruye y publica la edición desde D1 sin llamar al modelo (por ejemplo, tras una corrección manual).
- `POST /api/admin/reset`: reinicia el estado editorial local (solo en desarrollo).

Comprobaciones:

```bash
npm run check
```

## Despliegue

1. Inicia sesión en la CLI de Cloudflare (una sola vez):

   ```bash
   npx cf auth login
   ```

2. Crea el fichero de secretos de producción y rellénalo. Pon un techo de gasto mensual a la clave de OpenRouter.

   ```bash
   cp .prod.vars.example .prod.vars
   ```

3. Comprueba que todo compila y que los bindings se resuelven, sin subir nada:

   ```bash
   npm run deploy:check
   ```

4. Despliega:

   ```bash
   npm run deploy
   ```

**Dominio.** El Worker se publica en `cerocero.org` y `www.cerocero.org` (campo `domains` de `cloudflare.config.ts`). La zona está en la misma cuenta de Cloudflare, así que el despliegue crea los registros DNS y los certificados; no hay que tocar nada a mano.

`scripts/deploy.mjs` crea la base D1 si no existe, aplica las migraciones pendientes y crea el índice Vectorize (`bge-m3`, 1024 dimensiones, coseno). Después despliega el Worker con los secretos. El espacio KV se crea en el primer despliegue y se reutiliza en los siguientes. El script se puede repetir sin riesgo.

**El cron está en pausa por defecto.** La edición automática necesita el plan Workers Paid, porque en Workers Free cada paso de un Workflow solo admite 50 subpeticiones y 10 ms de CPU. Cuando la cuenta esté en Paid, actívalo con:

```bash
CLOUDFLARE_ENABLE_CRON=1 npm run deploy
```

**R2 es opcional.** Sin R2, el texto original de cada documento, que sirve de referencia para la verificación literal, se guarda en D1 durante 7 días; las citas verificadas se conservan siempre. Si activas R2 en el panel de Cloudflare, el texto original y el histórico de ediciones pasan a R2:

```bash
CLOUDFLARE_USE_R2=1 npm run deploy
```

La primera edición se publica a la siguiente hora de `EDITION_HOURS`. Hasta entonces, `/api/edition` responde 503 y la portada muestra «Todavía no hay ninguna edición publicada»; en producción nunca se sirve la demo. Para no esperar:

```bash
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" https://cerocero.org/api/admin/run-edition
```

Coste orientativo: plan Workers Paid (unos 5 USD al mes) más el consumo de OpenRouter. Cada edición hace una llamada de agrupación, extracciones y conciliaciones con el modelo rápido (como máximo 26 grupos de 4 documentos, unas 100 extracciones) y hasta 24 redacciones con el modelo de calidad. Con varias horas entre ediciones, lo normal es llegar a esos topes.

## Despliegue fuera de Cloudflare (Node o Docker)

El mismo núcleo corre en un único proceso de Node 24: API, PWA y, si se activa, el planificador cada 3 minutos. Los datos van a `DATA_DIR`: un fichero SQLite (base de datos, clave-valor y estado de los trabajos) y un directorio con los textos originales. Se aplican las mismas migraciones que en D1. Node ejecuta el TypeScript directamente, sin paso de compilación.

Con Docker, en cualquier servidor:

```bash
cp .env.example .env
```

```bash
docker compose up -d --build
```

Sin Docker, con Node 24:

```bash
npm ci && npm run node:start
```

La web queda en `http://localhost:8787`. Para desarrollo (`ENVIRONMENT=development`, demo y admin sin token, recarga al cambiar el código): `npm run node:dev`.

**El planificador está apagado por defecto**, como el cron en Cloudflare: actívalo con `ENABLE_SCHEDULER=1` en `.env`. Los trabajos se ejecutan en el propio proceso, con reintentos por paso, y el resultado de cada paso se guarda en la base de datos: si el proceso se reinicia a mitad de una edición, al arrancar la retoma saltando los pasos ya hechos (salvo que tenga más de 2 horas; entonces la da por interrumpida).

**Sin disco persistente** (Cloud Run, contenedores sin volumen): usa libSQL/Turso con `DATABASE_URL=libsql://…` y `DATABASE_AUTH_TOKEN`, y `BLOB_STORE=none` para que los textos originales vayan a la base de datos. Las migraciones son las mismas.

**Agrupación semántica en Node:** con `EMBEDDINGS=openai:text-embedding-3-small` (u otro `proveedor:modelo` compatible con `/embeddings`, por ejemplo `ollama:bge-m3`) los acontecimientos se comparan por similitud, con un índice vectorial guardado en la misma base de datos. Sin `EMBEDDINGS`, la agrupación usa solo los acontecimientos recientes.

Copia de seguridad: basta con el volumen de datos (`cerocero.sqlite` y `blobs/`). Para copias continuas a un almacén S3/R2, Litestream funciona con este SQLite.

**Comparar proveedores de LLM** con documentos reales ya ingeridos (la misma extracción que en producción: respuestas válidas, afirmaciones con cita literal comprobada, latencia y coste):

```bash
npm run llm:benchmark -- --model openrouter:deepseek/deepseek-v4.1-flash-1017 --model openai:gpt-5-mini --docs 20
```

Sin `--yes` solo enseña qué documentos y modelos usaría; con `--yes` hace las llamadas y guarda el informe en `data/benchmarks/`.

## Estructura

```
src/index.ts            Worker de Cloudflare: capa fina sobre la API, los trabajos y el cron
src/http/api.ts         API de lectura y admin, portable (Request/Response estándar)
src/jobs/               Trabajos: edición, refresco y pasada del cron, como pasos con reintentos
src/schedule.ts         Qué hace cada pasada del cron
src/ports/              Interfaces del núcleo: base de datos, clave-valor, ficheros, vectores, LLM, trabajos
src/adapters/cloudflare Contexto a partir de D1, KV, R2, Vectorize y Workers AI; Workflows y su planificador
src/adapters/inline/    Ejecutor de pasos en proceso, con reintentos (para otros runtimes)
src/adapters/node/      Node 24: SQLite (node:sqlite), ficheros, cron, servidor HTTP, banco de pruebas
src/adapters/sql/       Sobre cualquier base SQL: clave-valor, trabajos duraderos, índice vectorial
src/adapters/libsql/    libSQL/Turso por HTTP (sin disco)
src/adapters/llm/       Router de modelos por tarea y proveedores (OpenRouter)
src/pipeline/           Etapas: ingest, cluster, extract, reconcile, draft, publish
src/edition/            Ranking de portada y construcción de la instantánea
src/verification/       Reglas deterministas: estados, importancia, cita literal
src/sources/            Catálogo de fuentes y parser RSS/Atom
src/llm/                Prompts y búsqueda semántica
public/                 PWA: app.js, estilos, service worker, iconos
migrations/             Esquema D1
```

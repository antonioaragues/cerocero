import { z } from "zod";

/**
 * Strict schemas and editorial prompts aligned with ESPECIFICACIONES.md §1 and §3.
 */

export const BatchClusterSchema = z.object({
  clusters: z.array(
    z.object({
      clusterId: z.string().min(2).max(80),
      existingEventId: z.string().nullable(),
      relatedEventId: z.string().nullable(),
      section: z.enum(["nacional", "internacional", "economia"]),
      topicTitleEs: z.string().min(6).max(200),
      documentIndices: z.array(z.number().int().nonnegative()).min(1),
      priority: z.enum(["alta", "media", "baja"]),
    })
  ),
  discardedIndices: z.array(z.number().int().nonnegative()),
});

export const BATCH_CLUSTER_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["clusters", "discardedIndices"],
  properties: {
    clusters: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "clusterId",
          "existingEventId",
          "relatedEventId",
          "section",
          "topicTitleEs",
          "documentIndices",
          "priority",
        ],
        properties: {
          clusterId: { type: "string" },
          existingEventId: { type: ["string", "null"] },
          relatedEventId: { type: ["string", "null"] },
          section: { type: "string", enum: ["nacional", "internacional", "economia"] },
          topicTitleEs: { type: "string" },
          documentIndices: {
            type: "array",
            items: { type: "integer" },
          },
          priority: { type: "string", enum: ["alta", "media", "baja"] },
        },
      },
    },
    discardedIndices: {
      type: "array",
      items: { type: "integer" },
    },
  },
};

export const BATCH_CLUSTERING_SYSTEM_PROMPT = `Eres el editor jefe de una portada de noticias europea sobria (ámbito España + Internacional + Economía).
Tu tarea es AGRUPAR un lote de documentos recién ingeridos en ACONTECIMIENTOS CONCRETOS (§3.3) y descartar ruido.

Reglas estrictas de agrupación:
1. AGRUPA CON DECISIÓN: todas las piezas, ángulos, declaraciones, cruces de reproches o crónicas que traten sobre el MISMO acontecimiento concreto (por ejemplo, todos los artículos sobre un debate electoral, una misma cumbre, una misma votación parlamentaria, un mismo ataque o una misma noticia económica) DEBEN ir en el MISMO clúster, aunque los titulares destaquen frases o protagonistas distintos o estén en idiomas diferentes (ES, EN, FR, DE).
2. Reutiliza "existingEventId" (exactamente el ID dado) si el acontecimiento ya existe en la lista de acontecimientos activos de los últimos 3 días. Si es un acontecimiento nuevo, pon existingEventId: null.
3. Usa "relatedEventId" solo si es un acontecimiento distinto pero derivado o conectado con uno existente; si no, null.
4. Pon en "discardedIndices" cualquier artículo que sea ruido no informativo: memes, encuestas de «quién ganó», horóscopos, prensa rosa, deportes, artículos atemporales de opinión/ensayo sin hecho noticioso concreto o tráfico/estilo de vida irrelevante.
5. Cada índice de documento (0..N-1) debe aparecer EXACTAMENTE una vez (en un único clúster o en discardedIndices).
6. "topicTitleEs" debe ser un título descriptivo neutro en español del acontecimiento (no un titular sensacionalista).
7. Asigna "priority" según impacto real y consecuencias (alta / media / baja), nunca por viralidad.`;

export const ExtractedClaimsSchema = z.object({
  section: z.enum(["nacional", "internacional", "economia"]),
  eventTopicHint: z.string().min(4).max(240),
  claims: z
    .array(
      z.object({
        textEs: z.string().min(8).max(500),
        kind: z.enum(["hecho", "declaracion"]),
        speaker: z.string().nullable(),
        literalQuote: z.string().min(12).max(900),
        stance: z.enum(["apoya", "contradice"]),
        suggestedLevel: z.enum(["A", "B", "C", "D"]),
        isCompetentPrimary: z.boolean(),
      })
    )
    .max(10),
  signals: z.object({
    impacto: z.enum(["alto", "medio", "bajo", "ninguno"]),
    consecuencia: z.enum(["alto", "medio", "bajo", "ninguno"]),
    utilidadInmediata: z.enum(["alto", "medio", "bajo", "ninguno"]),
    isStatementOnlyControversy: z.boolean(),
  }),
});

export const EXTRACTED_CLAIMS_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["section", "eventTopicHint", "claims", "signals"],
  properties: {
    section: { type: "string", enum: ["nacional", "internacional", "economia"] },
    eventTopicHint: { type: "string" },
    claims: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "textEs",
          "kind",
          "speaker",
          "literalQuote",
          "stance",
          "suggestedLevel",
          "isCompetentPrimary",
        ],
        properties: {
          textEs: { type: "string" },
          kind: { type: "string", enum: ["hecho", "declaracion"] },
          speaker: { type: ["string", "null"] },
          literalQuote: { type: "string" },
          stance: { type: "string", enum: ["apoya", "contradice"] },
          suggestedLevel: { type: "string", enum: ["A", "B", "C", "D"] },
          isCompetentPrimary: { type: "boolean" },
        },
      },
    },
    signals: {
      type: "object",
      additionalProperties: false,
      required: ["impacto", "consecuencia", "utilidadInmediata", "isStatementOnlyControversy"],
      properties: {
        impacto: { type: "string", enum: ["alto", "medio", "bajo", "ninguno"] },
        consecuencia: { type: "string", enum: ["alto", "medio", "bajo", "ninguno"] },
        utilidadInmediata: { type: "string", enum: ["alto", "medio", "bajo", "ninguno"] },
        isStatementOnlyControversy: { type: "boolean" },
      },
    },
  },
};

export const EXTRACTION_SYSTEM_PROMPT = `Eres un extractor periodístico riguroso. Tu función NO es decidir qué es verdad, sino extraer afirmaciones atómicas verificables de un documento fuente.

Reglas estrictas:
1. Cada afirmación DEBE incluir un "literalQuote" copiado EXACTAMENTE carácter por carácter del texto original (en el idioma original del documento, sin traducirlo ni modificar palabras, entre 20 y 400 caracteres).
2. "textEs" se redacta siempre en español claro y directo, enfocándote en los hechos centrales del acontecimiento (qué ocurrió, quién participó, decisiones, cifras, consecuencias) para que afirmaciones equivalentes de distintos medios puedan corroborarse entre sí.
3. Distingue "hecho" (suceso, dato, votación, norma, celebración de un acto o debate, servicio) de "declaracion" (predicción, promesa, crítica o valoración de un portavoz).
4. "isCompetentPrimary" solo es true si la fuente tiene autoridad directa sobre el hecho concreto (BOE, Congreso, INE, AEMET, Adif sobre su servicio, Comisión Europea sobre sus expedientes).
5. Evalúa las señales de importancia (impacto, consecuencia, utilidadInmediata) sin valorar clics ni ruido en redes.`;

export const DraftStorySchema = z.object({
  headline: z.string().min(12).max(160),
  summary: z.string().min(20).max(360),
  bodyParagraphs: z.array(z.string().min(20)).min(2).max(6),
  whyHere: z.string().min(10).max(160),
  updateSentence: z.string().min(10).max(220),
});

export const DRAFT_STORY_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["headline", "summary", "bodyParagraphs", "whyHere", "updateSentence"],
  properties: {
    headline: { type: "string" },
    summary: { type: "string" },
    bodyParagraphs: {
      type: "array",
      items: { type: "string" },
    },
    whyHere: { type: "string" },
    updateSentence: { type: "string" },
  },
};

export const DRAFTING_SYSTEM_PROMPT = `Eres redactor de un periódico europeo sobrio y preciso en español.
Recibes ÚNICAMENTE afirmaciones ya evaluadas con su estado oficial (confirmada, atribuida, en_disputa, abierta, desmentida).

Reglas inquebrantables:
1. Regla de titular: el titular y el resumen SOLO pueden afirmar hechos con estado "confirmada". Si no hay ningún hecho confirmado y todo está en estado "atribuida" o "en_disputa", atribúyelo expresamente en el titular y resumen ("Según...", "X afirma que...").
2. No añadas ningún dato, cifra ni causa que no figure en las afirmaciones proporcionadas.
3. Si existe alguna afirmación "abierta", indícalo expresamente ("Se desconoce...").
4. Estilo periodístico sobrio, sin adjetivos grandilocuentes ni guiones largos (—).`;

export const LongGapSummarySchema = z.object({
  summary: z.string().min(40).max(650),
});

export const LONG_GAP_SUMMARY_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["summary"],
  properties: {
    summary: { type: "string" },
  },
};

export const LONG_GAP_SUMMARY_PROMPT = `Redacta un único párrafo sobrio en español (máximo 75 palabras) que resuma las principales novedades verificadas de los últimos días para un lector que lleva más de 48 horas sin consultar la portada. Solo afirma hechos confirmados; atribuye lo que solo esté atribuido; sin adjetivos grandilocuentes ni guiones largos (—).`;

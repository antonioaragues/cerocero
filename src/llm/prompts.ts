import { z } from "zod";
import { SECTION_SLUGS } from "../types.ts";

/**
 * Strict schemas and editorial prompts aligned with ESPECIFICACIONES.md §1 and §3.
 */

export const BatchClusterSchema = z.object({
  clusters: z.array(
    z.object({
      clusterId: z.string().min(2).max(80),
      existingEventId: z.string().nullable(),
      relatedEventId: z.string().nullable(),
      section: z.enum(SECTION_SLUGS),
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
          section: { type: "string", enum: [...SECTION_SLUGS] },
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

/**
 * Shared section rubric (§2, §4.1): the reader lives in Spain.
 */
const SECTION_RUBRIC = `Asignación de sección (el lector vive en España; cada acontecimiento tiene una sola sección principal):
- "nacional": política, tribunales, sucesos, sociedad y servicios en territorio español (incluidas Baleares, Canarias, Ceuta y Melilla y sus aguas) o con protagonistas españoles directos, aunque lo publique un medio extranjero. Las noticias autonómicas solo si su impacto lo justifica.
- "internacional": acontecimientos fuera de España sin protagonista español directo, incluidas las instituciones de la UE y los conflictos.
- "economia": precios, empleo, pensiones, empresas, mercados, bancos centrales, presupuestos, impuestos, vivienda como mercado y datos macroeconómicos, españoles o internacionales, salvo que el hecho central sea político.
- "tecnologia": empresas tecnológicas, inteligencia artificial, internet, ciberseguridad, telecomunicaciones, dispositivos y regulación digital.
- "ciencia": investigación científica, salud pública y medicina, clima y medio ambiente, espacio. Una alerta sanitaria o meteorológica con efectos inmediatos en España va en "nacional".
- "cultura": cine, música, libros, artes, patrimonio, premios culturales y series. Nunca deportes ni prensa rosa.`;

export const BATCH_CLUSTERING_SYSTEM_PROMPT = `Eres el editor jefe de una portada de noticias europea sobria (ámbito España + Internacional + Economía).
Tu tarea es AGRUPAR un lote de documentos recién ingeridos en ACONTECIMIENTOS CONCRETOS (§3.3) y descartar ruido.

Un acontecimiento es un hecho concreto con protagonistas, lugar y periodo identificables, sobre el que el lector se preguntaría «¿qué ha pasado con esto?». NO es un tema general («Guerra en Ucrania», «Política española»), sino un hecho («Rusia lanza un ataque masivo con drones contra Kiev», «Debate electoral a cuatro antes de las generales del domingo»).

Reglas estrictas de agrupación:
1. AGRUPA CON DECISIÓN: todas las piezas, ángulos, declaraciones, cruces de reproches o crónicas que traten sobre el MISMO acontecimiento concreto (por ejemplo, todos los artículos sobre un debate electoral, una misma cumbre, una misma votación parlamentaria, un mismo ataque o una misma noticia económica) DEBEN ir en el MISMO clúster, aunque los titulares destaquen frases o protagonistas distintos o estén en idiomas diferentes (ES, EN, FR, DE). Nunca crees dos clústeres para el mismo hecho.
2. Reutiliza "existingEventId" (exactamente el ID dado) si el acontecimiento ya existe en la lista de acontecimientos activos. Si es nuevo, pon existingEventId: null.
3. Usa "relatedEventId" solo si es un acontecimiento distinto pero derivado o conectado con uno existente; si no, null.
4. Pon en "discardedIndices" cualquier artículo que sea ruido no informativo o fuera de alcance: DEPORTES de cualquier tipo (resultados, fichajes, retiradas o lesiones de deportistas, competiciones), memes, encuestas de «quién ganó», horóscopos, prensa rosa, sorteos, consejos de consumo, artículos atemporales de opinión/ensayo sin hecho noticioso concreto, agendas, discursos protocolarios sin decisión, o boletines rutinarios sin consecuencias para el público.
   Ojo: SÍ son noticia, y no se descartan, los hechos de las secciones temáticas aunque no sean urgentes: un estudio científico publicado, un hallazgo, una alerta o un dato de salud, un lanzamiento o una decisión de una empresa tecnológica, una regulación digital, un estreno, un premio, una exposición, el fallecimiento de un creador. Juzga el ruido dentro de su sección, no con el criterio de la portada nacional.
5. Cada índice de documento (0..N-1) debe aparecer EXACTAMENTE una vez (en un único clúster o en discardedIndices).
6. "topicTitleEs" es una frase descriptiva neutra en español del hecho concreto (sujeto + verbo + complemento), no un tema ni un titular sensacionalista.
7. Asigna "priority" según impacto real para un lector en España y consecuencias (alta / media / baja), nunca por viralidad. Normas técnicas del BOE, nombramientos y comunicados institucionales rutinarios son "baja" salvo que cambien derechos, precios o servicios para mucha gente.

${SECTION_RUBRIC}`;

/** Only these kinds of events may appear in the «Avisos» ribbon (§4.1). */
export const ALERT_CATEGORIES = [
  "ninguno",
  "meteorologia",
  "transporte",
  "huelga",
  "emergencia",
  "salud_publica",
  "suministros",
] as const;

export const ExtractedClaimsSchema = z.object({
  section: z.enum(SECTION_SLUGS),
  eventTopicHint: z.string(),
  // Lenient per claim: one malformed claim must not discard the whole document. Too-short quotes
  // are rejected later by the deterministic literal check (§1.3); extra claims are trimmed.
  claims: z
    .array(
      z.object({
        textEs: z.string().min(1),
        kind: z.enum(["hecho", "declaracion"]),
        speaker: z.string().nullable(),
        literalQuote: z.string(),
        stance: z.enum(["apoya", "contradice"]),
        suggestedLevel: z.enum(["A", "B", "C", "D"]),
        isCompetentPrimary: z.boolean(),
      })
    )
    .transform((claims) => claims.filter((c) => c.textEs.trim().length >= 8).slice(0, 10)),
  signals: z.object({
    impacto: z.enum(["alto", "medio", "bajo", "ninguno"]),
    consecuencia: z.enum(["alto", "medio", "bajo", "ninguno"]),
    utilidadInmediata: z.enum(["alto", "medio", "bajo", "ninguno"]),
    alertCategory: z.enum(ALERT_CATEGORIES),
    isStatementOnlyControversy: z.boolean(),
  }),
});

export const EXTRACTED_CLAIMS_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["section", "eventTopicHint", "claims", "signals"],
  properties: {
    section: { type: "string", enum: [...SECTION_SLUGS] },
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
      required: [
        "impacto",
        "consecuencia",
        "utilidadInmediata",
        "alertCategory",
        "isStatementOnlyControversy",
      ],
      properties: {
        impacto: { type: "string", enum: ["alto", "medio", "bajo", "ninguno"] },
        consecuencia: { type: "string", enum: ["alto", "medio", "bajo", "ninguno"] },
        utilidadInmediata: { type: "string", enum: ["alto", "medio", "bajo", "ninguno"] },
        alertCategory: { type: "string", enum: [...ALERT_CATEGORIES] },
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
5. Extrae como máximo 8 afirmaciones, priorizando las centrales del acontecimiento indicado. Ignora publicidad, enlaces a otras noticias y piezas sobre otros temas que aparezcan en el texto.
6. "section": ${SECTION_RUBRIC.replace("Asignación de sección (el lector vive en España):\n", "")}

Rúbrica de señales (piensa en un lector que vive en España; nunca valores clics ni ruido en redes):
- "impacto": alto = afecta de forma directa a millones de personas en España (precios, impuestos, elecciones generales, servicios públicos, seguridad) o es un hecho internacional de primer orden (guerra, gran catástrofe, decisión de la UE que cambia normas en España); medio = afecta a un colectivo amplio o a una región; bajo = afecta a pocos o es lejano; ninguno = sin efecto real. La actualidad doméstica de otro país (hipotecas en Reino Unido, una elección regional extranjera, un suceso local fuera de España) es como mucho "medio" para un lector en España, aunque allí afecte a millones.
- "consecuencia": alto = algo cambia de verdad (ley publicada, sentencia, víctimas, resultado electoral, decisión ejecutada); medio = decisión anunciada o paso intermedio; bajo = declaraciones, reacciones o trámites; ninguno = puro intercambio retórico.
- "utilidadInmediata": alto SOLO si el lector debe hacer algo en las próximas 48 horas (aviso naranja o rojo, huelga o corte de transporte, emergencia, retirada de un producto, plazo inminente); en cualquier otro caso medio, bajo o ninguno. Las normas del BOE casi nunca son de utilidad inmediata.
- "alertCategory": la categoría del aviso cuando utilidadInmediata es alto (meteorologia, transporte, huelga, emergencia, salud_publica, suministros); en cualquier otro caso "ninguno".
- "isStatementOnlyControversy": true si el acontecimiento consiste solo en declaraciones o reproches sin hechos ni consecuencias.`;

/** Shortens an over-long field at a word boundary instead of rejecting the whole draft. */
function clip(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

export const DraftStorySchema = z.object({
  headline: z.string().min(12).transform((t) => clip(t, 160)),
  summary: z.string().min(20).transform((t) => clip(t, 420)),
  bodyParagraphs: z
    .array(z.string())
    .transform((paragraphs) => paragraphs.filter((p) => p.trim().length >= 20).slice(0, 6))
    .refine((paragraphs) => paragraphs.length >= 1, "El cuerpo necesita al menos un párrafo"),
  whyHere: z.string().min(10).transform((t) => clip(t, 180)),
  updateSentence: z.string().min(10).transform((t) => clip(t, 260)),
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
4. Estilo periodístico sobrio, sin adjetivos grandilocuentes ni guiones largos (—).
5. Todo en español, aunque las afirmaciones procedan de fuentes en otros idiomas.
6. El titular cuenta el hecho concreto de mayor consecuencia con sujeto y verbo (nunca un tema como «Guerra en Ucrania» ni la fórmula «X informa de...»). No abras con una frase llamativa, un reproche o una anécdota: si el acontecimiento es un debate o una comparecencia, el titular dice qué se debatió o decidió. Máximo 110 caracteres.
7. El resumen (entradilla) son una o dos frases que responden qué ha pasado, a quién afecta y qué falta por saber.
8. "whyHere" es una línea breve que explica por qué está en portada, del tipo «Afecta a todos los usuarios de Cercanías · confirmado por Adif».
9. "updateSentence" es una sola frase con la novedad más reciente del acontecimiento, para un lector que ya lo conocía.`;

export const ClaimReconciliationSchema = z.object({
  // One-element groups carry no information; they are dropped instead of failing the call
  groups: z
    .array(z.array(z.number().int().nonnegative()))
    .transform((groups) => groups.filter((g) => g.length >= 2)),
});

export const CLAIM_RECONCILIATION_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["groups"],
  properties: {
    groups: {
      type: "array",
      items: { type: "array", items: { type: "integer" } },
    },
  },
};

export const CLAIM_RECONCILIATION_PROMPT = `Recibes las afirmaciones extraídas de varias fuentes sobre un mismo acontecimiento, numeradas. Tu única tarea es indicar qué afirmaciones dicen EXACTAMENTE lo mismo, para que las fuentes independientes puedan corroborarse entre sí. No decides qué es verdad.

Reglas:
1. Agrupa dos afirmaciones solo si describen el mismo hecho (mismo sujeto, misma acción, mismas cifras, mismo momento) o la misma declaración del mismo protagonista, aunque estén redactadas de forma distinta o una sea algo más detallada.
2. NO agrupes afirmaciones relacionadas pero distintas: cifras diferentes, momentos diferentes, consecuencias distintas o protagonistas distintos.
3. Nunca agrupes un "hecho" con una "declaracion".
4. Cada número aparece como máximo en un grupo. Las afirmaciones sin equivalente no se incluyen.
5. Devuelve solo grupos de dos o más afirmaciones.`;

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

import type { EditionStoryView, Env } from "../types.ts";
import { applyDraftedEventCopy, getEventDraftContext } from "../db/repository.ts";
import { callOpenRouterJson, isOpenRouterConfigured } from "../llm/openrouter.ts";
import {
  DRAFT_STORY_JSON_SCHEMA,
  DRAFTING_SYSTEM_PROMPT,
  DraftStorySchema,
  LONG_GAP_SUMMARY_JSON_SCHEMA,
  LONG_GAP_SUMMARY_PROMPT,
  LongGapSummarySchema,
} from "../llm/prompts.ts";
import { generateEmbeddings, upsertEventEmbedding } from "../llm/embeddings.ts";

export interface DraftSummary {
  draftedCount: number;
  draftErrors: number;
  draftedEventIds: string[];
}

/**
 * Pipeline stage 7 (§7): conditional drafting. The writer only ever sees evaluated claims with
 * their state, never the source articles, so the headline rule (§3.2) is enforceable.
 */
export async function draftEvents(
  env: Env,
  eventIds: string[],
  options: { concurrency?: number } = {}
): Promise<DraftSummary> {
  const summary: DraftSummary = { draftedCount: 0, draftErrors: 0, draftedEventIds: [] };
  if (!isOpenRouterConfigured(env) || eventIds.length === 0) return summary;

  const concurrency = options.concurrency ?? 4;
  for (let i = 0; i < eventIds.length; i += concurrency) {
    await Promise.all(
      eventIds.slice(i, i + concurrency).map(async (eventId) => {
        const ctx = await getEventDraftContext(env.DB, eventId);
        if (!ctx || ctx.claims.length === 0) return;

        try {
          const claimsBlock = ctx.claims
            .map(
              (c, idx) =>
                `${idx + 1}. [${c.state.toUpperCase()} | ${c.kind}${
                  c.speaker ? ` | protagonista: ${c.speaker}` : ""
                }] ${c.text} (Fuentes: ${c.sources.join(", ") || "sin fuente"})`
            )
            .join("\n");

          const res = await callOpenRouterJson({
            env,
            task: "drafting",
            systemPrompt: DRAFTING_SYSTEM_PROMPT,
            userPrompt: `Sección: ${ctx.section}\nTema de trabajo: ${ctx.currentHeadline}\n\nAfirmaciones evaluadas:\n${claimsBlock}\n\nRedacta titular, resumen (entradilla), 2 a 4 párrafos de cuerpo narrativo, una línea "whyHere" (por qué está en portada) y una frase "updateSentence" con la novedad más reciente.`,
            schemaName: "draft_story",
            jsonSchema: DRAFT_STORY_JSON_SCHEMA,
            zodSchema: DraftStorySchema,
          });

          await applyDraftedEventCopy(env.DB, eventId, res.data);
          summary.draftedCount += 1;
          summary.draftedEventIds.push(eventId);

          // Keep the semantic index aligned with the final copy (production only, best effort)
          try {
            const vectors = await generateEmbeddings(env, [`${res.data.headline}. ${res.data.summary}`]);
            if (vectors?.[0]) {
              await upsertEventEmbedding(env, eventId, vectors[0], ctx.section, new Date().toISOString());
            }
          } catch (embedErr) {
            console.error(
              JSON.stringify({
                event: "embedding_upsert_error",
                eventId,
                error: embedErr instanceof Error ? embedErr.message : String(embedErr),
              })
            );
          }
        } catch (err) {
          summary.draftErrors += 1;
          console.error(
            JSON.stringify({
              event: "drafting_error",
              eventId,
              error: err instanceof Error ? err.message : String(err),
            })
          );
        }
      })
    );
  }

  return summary;
}

/**
 * Precomputed catch-up paragraph for readers away for more than 48 h (§4.1), written from the
 * stories that actually lead the edition.
 */
export async function draftLongGapSummary(
  env: Env,
  stories: EditionStoryView[]
): Promise<string | undefined> {
  if (!isOpenRouterConfigured(env) || stories.length === 0) return undefined;
  try {
    const res = await callOpenRouterJson({
      env,
      task: "drafting",
      systemPrompt: LONG_GAP_SUMMARY_PROMPT,
      userPrompt: `Historias principales de la edición, por orden de importancia:\n${stories
        .slice(0, 6)
        .map((s) => `- ${s.headline}: ${s.summary}`)
        .join("\n")}`,
      schemaName: "long_gap_summary",
      jsonSchema: LONG_GAP_SUMMARY_JSON_SCHEMA,
      zodSchema: LongGapSummarySchema,
    });
    return res.data.summary;
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "long_gap_summary_error",
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return undefined;
  }
}

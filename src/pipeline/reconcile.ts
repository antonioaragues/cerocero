import type { Env } from "../types.ts";
import {
  getEventClaimsWithOrigins,
  mergeEquivalentClaims,
  reevaluateEventClaims,
  type ReconcilableClaim,
  type ReevaluationOutcome,
} from "../db/repository.ts";
import { callOpenRouterJson, isOpenRouterConfigured } from "../llm/openrouter.ts";
import {
  CLAIM_RECONCILIATION_JSON_SCHEMA,
  CLAIM_RECONCILIATION_PROMPT,
  ClaimReconciliationSchema,
} from "../llm/prompts.ts";

const MAX_CLAIMS_PER_RECONCILIATION = 50;

/**
 * Validates the model's grouping deterministically: indices must exist, appear once, share the same
 * kind (a fact never merges with a statement) and bring together at least two different origins
 * (merging two claims from the same outlet adds no corroboration). Returns claim ID groups, oldest first.
 */
export function sanitizeClaimGroups(groups: number[][], claims: ReconcilableClaim[]): string[][] {
  const used = new Set<number>();
  const result: string[][] = [];

  for (const group of groups) {
    const indices = [...new Set(group)].filter(
      (idx) => Number.isInteger(idx) && idx >= 0 && idx < claims.length && !used.has(idx)
    );
    if (indices.length < 2) continue;

    const members = indices.map((idx) => claims[idx]!);
    const kind = members[0]!.kind;
    if (members.some((m) => m.kind !== kind)) continue;

    // Merging claims backed by a single origin adds no corroboration
    if (new Set(members.flatMap((m) => m.origins)).size < 2) continue;

    indices.sort((a, b) => a - b).forEach((idx) => used.add(idx));
    result.push(indices.map((idx) => claims[idx]!.id));
  }

  return result;
}

export interface ReconciliationResult {
  eventId: string;
  merged: number;
  outcome: ReevaluationOutcome | null;
}

/**
 * §3.1 corroboration across outlets: the model only says which claims are the same; the rules
 * engine then recomputes every state from the merged evidence.
 */
export async function reconcileEventClaims(env: Env, eventId: string): Promise<ReconciliationResult> {
  const none: ReconciliationResult = { eventId, merged: 0, outcome: null };
  if (!isOpenRouterConfigured(env)) return none;

  const claims = (await getEventClaimsWithOrigins(env.DB, eventId)).slice(0, MAX_CLAIMS_PER_RECONCILIATION);
  const distinctOrigins = new Set(claims.flatMap((c) => c.origins));
  if (claims.length < 2 || distinctOrigins.size < 2) return none;

  const list = claims
    .map(
      (c, idx) =>
        `[${idx}] (${c.kind}${c.speaker ? `; protagonista: ${c.speaker}` : ""}; fuentes: ${
          c.origins.join(", ") || "sin fuente"
        }) ${c.text}`
    )
    .join("\n");

  const res = await callOpenRouterJson({
    env,
    task: "extraction",
    systemPrompt: CLAIM_RECONCILIATION_PROMPT,
    userPrompt: `Afirmaciones del acontecimiento:\n${list}`,
    schemaName: "claim_reconciliation",
    jsonSchema: CLAIM_RECONCILIATION_JSON_SCHEMA,
    zodSchema: ClaimReconciliationSchema,
  });

  const groups = sanitizeClaimGroups(res.data.groups, claims);
  if (groups.length === 0) return none;

  const merged = await mergeEquivalentClaims(env.DB, eventId, groups);
  const outcome = await reevaluateEventClaims(env.DB, eventId);
  return { eventId, merged, outcome };
}

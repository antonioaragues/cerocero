/**
 * Deterministic lexical similarity & candidate selection for §3.3 event clustering
 * and claim deduplication (works locally without Vectorize and complements Vectorize in production).
 */

const STOPWORDS = new Set([
  "el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del", "al", "a", "en",
  "con", "por", "para", "sin", "sobre", "entre", "tras", "ante", "bajo", "desde", "hasta",
  "que", "se", "su", "sus", "es", "son", "fue", "han", "ha", "hay", "como", "mas", "pero",
  "este", "esta", "estos", "estas", "ese", "esa", "todo", "todos", "toda", "todas", "ya",
  "the", "and", "for", "with", "that", "from", "this", "have", "will", "into", "after",
  "les", "des", "une", "dans", "pour", "avec", "sur", "par", "est", "sont",
  "der", "die", "das", "und", "mit", "von", "fur", "ein", "eine", "den",
]);

export function tokenizeSignificant(text: string): Set<string> {
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ");

  const tokens = new Set<string>();
  for (const raw of normalized.split(/\s+/)) {
    if (raw.length >= 3 && !STOPWORDS.has(raw)) {
      tokens.add(raw);
    }
  }
  return tokens;
}

export function tokenOverlapSimilarity(a: string, b: string): number {
  const setA = tokenizeSignificant(a);
  const setB = tokenizeSignificant(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }

  const union = setA.size + setB.size - intersection;
  const jaccard = union > 0 ? intersection / union : 0;
  const containment = intersection / Math.min(setA.size, setB.size);

  // Blend Jaccard + containment so short headlines still match detailed event summaries
  return Math.round((0.55 * jaccard + 0.45 * containment) * 1000) / 1000;
}

export interface EventCandidate {
  id: string;
  headline: string;
  summary: string;
  section: string;
}

export function rankLexicalEventCandidates(
  queryText: string,
  activeEvents: EventCandidate[],
  limit = 4,
  minScore = 0.2
): Array<EventCandidate & { score: number }> {
  return activeEvents
    .map((ev) => ({
      ...ev,
      score: tokenOverlapSimilarity(queryText, `${ev.headline} ${ev.summary}`),
    }))
    .filter((item) => item.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export interface ExistingClaimCandidate {
  id: string;
  text: string;
  kind: "hecho" | "declaracion";
}

/**
 * Matches a newly extracted claim against an existing claim in the same event
 * so independent corroborating sources attach to the same claim and can promote
 * `atribuida` -> `confirmada`.
 */
export function findMatchingClaim(
  newClaimText: string,
  newClaimKind: "hecho" | "declaracion",
  existingClaims: ExistingClaimCandidate[],
  threshold = 0.36
): ExistingClaimCandidate | null {
  let best: { claim: ExistingClaimCandidate; score: number } | null = null;

  for (const existing of existingClaims) {
    if (existing.kind !== newClaimKind) continue;
    const score = tokenOverlapSimilarity(newClaimText, existing.text);
    if (score >= threshold && (!best || score > best.score)) {
      best = { claim: existing, score };
    }
  }

  return best?.claim ?? null;
}

export function slugifyHeadline(text: string): string {
  const base = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return base || "acontecimiento";
}

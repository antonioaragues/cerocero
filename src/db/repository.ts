import type {
  ClaimKind,
  ClaimState,
  EditionSnapshot,
  EditionStoryView,
  EventSignals,
  EvidenceInput,
  EvidenceLevel,
  EvidenceStance,
  ParsedFeedItem,
  SectionSlug,
  SignalLevel,
  SourceConfig,
} from "../types.ts";
import { SOURCE_CATALOG } from "../sources/catalog.ts";
import { findMatchingClaim, slugifyHeadline, tokenizeSignificant } from "../verification/clustering.ts";
import {
  detectSubstantialUpdate,
  evaluateClaimState,
  type ClaimSnapshot,
} from "../verification/rules.ts";
import {
  computeImportanceScore,
  shouldActivateLiveMode,
} from "../verification/scoring.ts";
import type { AppContext } from "../ports/context.ts";
import type { Database, Statement } from "../ports/database.ts";

/**
 * Editorial persistence: relational database (D1 or SQLite), optional blob store (R2 or any
 * S3-compatible) for original texts and the edition archive, key-value store for the read path.
 */

export async function seedSourceCatalog(db: Database): Promise<void> {
  // Upsert so catalog fixes (feed URLs, tiers, levels) reach existing databases on the next run
  const stmt = db.prepare(
    `INSERT INTO sources
      (id, name, kind, default_level, section_hint, language, feed_url, site_url, tier, is_paywalled, enabled)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       kind = excluded.kind,
       default_level = excluded.default_level,
       section_hint = excluded.section_hint,
       language = excluded.language,
       feed_url = excluded.feed_url,
       site_url = excluded.site_url,
       tier = excluded.tier,
       is_paywalled = excluded.is_paywalled,
       enabled = 1`
  );

  const ids = SOURCE_CATALOG.map((s) => s.id);
  const placeholders = ids.map(() => "?").join(", ");

  await db.batch([
    ...SOURCE_CATALOG.map((s) =>
      stmt.bind(
        s.id,
        s.name,
        s.kind,
        s.defaultLevel,
        s.sectionHint,
        s.language,
        s.feedUrl,
        s.siteUrl,
        s.tier,
        s.isPaywalled ? 1 : 0
      )
    ),
    // Sources removed from the catalog stop counting as active
    db.prepare(`UPDATE sources SET enabled = 0 WHERE id NOT IN (${placeholders})`).bind(...ids),
  ]);
}

export async function getSourceFetchHeaders(
  db: Database,
  sourceId: string
): Promise<{ etag: string | null; lastModified: string | null }> {
  const row = await db
    .prepare("SELECT etag, last_modified FROM sources WHERE id = ?")
    .bind(sourceId)
    .first<{ etag: string | null; last_modified: string | null }>();

  return {
    etag: row?.etag ?? null,
    lastModified: row?.last_modified ?? null,
  };
}

export async function updateSourceFetchState(
  db: Database,
  sourceId: string,
  etag: string | null,
  lastModified: string | null,
  outcome: { ok: boolean; error?: string } = { ok: true }
): Promise<void> {
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `UPDATE sources
       SET etag = ?, last_modified = ?, last_fetched_at = ?,
           last_success_at = CASE WHEN ? = 1 THEN ? ELSE last_success_at END,
           last_error = CASE WHEN ? = 1 THEN NULL ELSE ? END
       WHERE id = ?`
    )
    .bind(
      etag,
      lastModified,
      nowIso,
      outcome.ok ? 1 : 0,
      nowIso,
      outcome.ok ? 1 : 0,
      outcome.error ?? "Error desconocido",
      sourceId
    )
    .run();
}

export interface SourceHealthRow {
  id: string;
  name: string;
  tier: string;
  last_fetched_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
}

export async function getSourceHealth(db: Database): Promise<SourceHealthRow[]> {
  const res = await db
    .prepare(
      `SELECT id, name, tier, last_fetched_at, last_success_at, last_error
       FROM sources WHERE enabled = 1 ORDER BY name`
    )
    .all<SourceHealthRow>();
  return res.results ?? [];
}

export async function storeIngestedDocument(
  ctx: Pick<AppContext, "db" | "blobs">,
  source: SourceConfig,
  item: ParsedFeedItem
): Promise<{ id: string; inserted: boolean; r2Key: string }> {
  const existing = await ctx.db.prepare("SELECT id, r2_key FROM documents WHERE url = ?")
    .bind(item.url)
    .first<{ id: string; r2_key: string | null }>();

  if (existing) {
    return {
      id: existing.id,
      inserted: false,
      r2Key: existing.r2_key ?? "",
    };
  }

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  // The original text is the reference for verbatim checks (§1.3): blob store when available,
  // else the database. The column keeps its historical name (r2_key) for any blob store.
  const r2Key = ctx.blobs ? `raw/${source.id}/${nowIso.slice(0, 10)}/${id}.txt` : null;
  const rawText = ctx.blobs ? null : item.content.slice(0, MAX_RAW_TEXT_CHARS);

  if (ctx.blobs && r2Key) {
    await ctx.blobs.put(r2Key, item.content, {
      metadata: {
        sourceId: source.id,
        url: item.url,
        language: source.language,
        publishedAt: item.publishedAt,
      },
    });
  }

  await ctx.db.prepare(
    `INSERT INTO documents
      (id, source_id, url, title, summary, language, published_at, fetched_at, r2_key, detected_origin, image_url, image_caption, processed, raw_text)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  )
    .bind(
      id,
      source.id,
      item.url,
      item.title,
      item.summary,
      source.language,
      item.publishedAt,
      nowIso,
      r2Key,
      item.detectedOrigin,
      item.imageUrl ?? null,
      item.imageCaption ?? null,
      rawText
    )
    .run();

  return { id, inserted: true, r2Key: r2Key ?? "" };
}

/** Upper bound for an original text kept in D1 (feeds rarely exceed it). */
export const MAX_RAW_TEXT_CHARS = 20_000;

/** Days an original text is kept in D1; verified quotes live on in `evidence`. */
export const RAW_TEXT_RETENTION_DAYS = 7;

/** Original text of a document for verbatim verification, from the blob store or the database. */
export async function getDocumentRawText(
  ctx: Pick<AppContext, "db" | "blobs">,
  doc: { id: string; r2_key: string | null; title: string; summary: string | null }
): Promise<string> {
  if (doc.r2_key && ctx.blobs) {
    const text = await ctx.blobs.get(doc.r2_key);
    if (text !== null) return text;
  }
  const row = await ctx.db.prepare("SELECT raw_text FROM documents WHERE id = ?")
    .bind(doc.id)
    .first<{ raw_text: string | null }>();
  return row?.raw_text || `${doc.title}. ${doc.summary ?? ""}`;
}

/** Frees D1 space: original texts older than the retention window are dropped. */
export async function pruneOldRawText(db: Database): Promise<number> {
  const cutoff = new Date(Date.now() - RAW_TEXT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const res = await db
    .prepare("UPDATE documents SET raw_text = NULL WHERE raw_text IS NOT NULL AND fetched_at < ?")
    .bind(cutoff)
    .run();
  return res.meta.changes ?? 0;
}

export interface UnprocessedDocumentRow {
  id: string;
  source_id: string;
  source_name: string;
  source_kind: string;
  default_level: EvidenceLevel;
  site_url: string;
  url: string;
  title: string;
  summary: string | null;
  language: string;
  published_at: string;
  r2_key: string | null;
  detected_origin: string | null;
  image_url: string | null;
  image_caption: string | null;
}

/** Documents older than this are not news any more and never enter clustering (§2 «actualidad»). */
export const MAX_DOCUMENT_AGE_HOURS = 36;

export function documentFreshnessCutoffIso(nowMs: number = Date.now()): string {
  return new Date(nowMs - MAX_DOCUMENT_AGE_HOURS * 60 * 60 * 1000).toISOString();
}

export async function getUnprocessedDocuments(
  db: Database,
  limit = 72,
  maxPerSource = 5,
  options: { sourceIds?: string[]; fetchedSinceIso?: string } = {}
): Promise<UnprocessedDocumentRow[]> {
  const filters = ["d.processed = 0", "d.published_at >= ?"];
  const params: unknown[] = [documentFreshnessCutoffIso()];

  if (options.sourceIds && options.sourceIds.length > 0) {
    filters.push(`d.source_id IN (${options.sourceIds.map(() => "?").join(", ")})`);
    params.push(...options.sourceIds);
  }
  if (options.fetchedSinceIso) {
    filters.push("d.fetched_at >= ?");
    params.push(options.fetchedSinceIso);
  }

  // Fetch a source-balanced slice using SQLite window function so one chatty source
  // or a single breaking event never starves international/economy/other outlets.
  const res = await db
    .prepare(
      `WITH ranked AS (
         SELECT d.id, d.source_id, s.name AS source_name, s.kind AS source_kind,
                s.default_level, s.site_url, d.url, d.title, d.summary, d.language,
                d.published_at, d.r2_key, d.detected_origin, d.image_url, d.image_caption,
                ROW_NUMBER() OVER (PARTITION BY d.source_id ORDER BY d.published_at DESC) AS rn
         FROM documents d
         JOIN sources s ON s.id = d.source_id
         WHERE ${filters.join(" AND ")}
       )
       SELECT id, source_id, source_name, source_kind, default_level, site_url,
              url, title, summary, language, published_at, r2_key, detected_origin,
              image_url, image_caption
       FROM ranked
       WHERE rn <= ?
       ORDER BY rn ASC, published_at DESC
       LIMIT ?`
    )
    .bind(...params, maxPerSource, limit)
    .all<UnprocessedDocumentRow>();

  return res.results ?? [];
}

/** Retires unprocessed documents that went stale before any edition picked them up. */
export async function retireStaleDocuments(db: Database): Promise<number> {
  const res = await db
    .prepare("UPDATE documents SET processed = 1 WHERE processed = 0 AND published_at < ?")
    .bind(documentFreshnessCutoffIso())
    .run();
  return res.meta.changes ?? 0;
}

export async function markDocumentsProcessed(db: Database, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.batch(ids.map((id) => db.prepare("UPDATE documents SET processed = 1 WHERE id = ?").bind(id)));
}

/**
 * Events that need Spanish copy: those with a substantial update first, then any active event
 * that never got drafted (e.g. a previous drafting call failed), most important first.
 */
export async function selectEventsToDraft(
  db: Database,
  dirtyEventIds: string[],
  maxTotal: number,
  perSection = 2
): Promise<string[]> {
  const selected = dirtyEventIds.slice(0, maxTotal);
  if (selected.length >= maxTotal) return selected;

  const cutoffIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  // Each section gets its strongest undrafted stories even when they would never reach the
  // front page (a culture or science story is rarely «important», but its section needs it);
  // then the global backlog by importance.
  const res = await db
    .prepare(
      `SELECT id, section, importance_score,
              ROW_NUMBER() OVER (PARTITION BY section ORDER BY importance_score DESC) AS rn
       FROM events
       WHERE status = 'activo' AND drafted_at IS NULL AND last_substantial_update_at >= ?
         AND (SELECT COUNT(*) FROM claims c WHERE c.event_id = events.id) > 0
       ORDER BY importance_score DESC`
    )
    .bind(cutoffIso)
    .all<{ id: string; section: string; importance_score: number; rn: number }>();

  const rows = res.results ?? [];
  for (const row of rows.filter((r) => r.rn <= perSection)) {
    if (selected.length >= maxTotal) break;
    if (!selected.includes(row.id)) selected.push(row.id);
  }
  for (const row of rows.filter((r) => r.importance_score >= 12)) {
    if (selected.length >= maxTotal) break;
    if (!selected.includes(row.id)) selected.push(row.id);
  }
  return selected;
}

export async function resetLocalEditorialState(ctx: Pick<AppContext, "db" | "kv">): Promise<void> {
  const db = ctx.db;
  await db.batch([
    db.prepare("DELETE FROM timeline_events"),
    db.prepare("DELETE FROM claim_history"),
    db.prepare("DELETE FROM evidence"),
    db.prepare("DELETE FROM claims"),
    db.prepare("DELETE FROM event_relations"),
    db.prepare("DELETE FROM events"),
    db.prepare("DELETE FROM editions"),
    db.prepare("UPDATE documents SET processed = 0"),
    db.prepare("UPDATE sources SET etag = NULL, last_modified = NULL"),
  ]);
  await ctx.kv.delete("edition:latest");
}

export async function getRecentActiveEvents(
  db: Database,
  days = 3
): Promise<Array<{ id: string; headline: string; summary: string; section: SectionSlug }>> {
  const cutoffIso = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const res = await db
    .prepare(
      `SELECT id, headline, summary, section
       FROM events
       WHERE status = 'activo' AND updated_at >= ?
       ORDER BY importance_score DESC, updated_at DESC
       LIMIT 60`
    )
    .bind(cutoffIso)
    .all<{ id: string; headline: string; summary: string; section: SectionSlug }>();

  return res.results ?? [];
}

export async function getActiveEventsByIds(
  db: Database,
  ids: string[]
): Promise<Array<{ id: string; headline: string; summary: string; section: SectionSlug }>> {
  if (ids.length === 0) return [];
  const res = await db
    .prepare(
      `SELECT id, headline, summary, section FROM events
       WHERE status = 'activo' AND id IN (${ids.map(() => "?").join(", ")})`
    )
    .bind(...ids)
    .all<{ id: string; headline: string; summary: string; section: SectionSlug }>();
  return res.results ?? [];
}

export interface VerifiedExtractedClaim {
  textEs: string;
  kind: ClaimKind;
  speaker: string | null;
  literalQuote: string;
  stance: EvidenceStance;
  level: EvidenceLevel;
  isCompetent: boolean;
  originKey: string;
}

export interface PersistDocumentInput {
  doc: UnprocessedDocumentRow;
  section: SectionSlug;
  topicHint: string;
  clusterDecision: "mismo" | "relacionado" | "nuevo";
  matchedEventId: string | null;
  claims: VerifiedExtractedClaim[];
  signals: EventSignals;
}

export interface PersistDocumentOutcome {
  eventId: string;
  isNewEvent: boolean;
  isSubstantialUpdate: boolean;
  substantialReasons: string[];
  importanceScore: number;
  qualifiesForAlert: boolean;
  activatedLiveMode: boolean;
}

/** True when a document's headline shares at least two significant words with the event topic. */
export function imageMatchesTopic(documentTitle: string, topic: string): boolean {
  const topicTokens = tokenizeSignificant(topic);
  let shared = 0;
  for (const t of tokenizeSignificant(documentTitle)) if (topicTokens.has(t)) shared += 1;
  return shared >= 2;
}

/** Minutes without substantial updates before an event leaves «En vivo / Crítico» mode (§7). */
export const LIVE_MODE_COOLDOWN_MINUTES = 75;

const SIGNAL_RANK: Record<SignalLevel, number> = {
  ninguno: 0,
  bajo: 1,
  medio: 2,
  alto: 3,
};

function maxSignal(a: SignalLevel | undefined, b: SignalLevel): SignalLevel {
  if (!a || !(a in SIGNAL_RANK)) return b;
  return SIGNAL_RANK[a] >= SIGNAL_RANK[b] ? a : b;
}

/**
 * Merges signals across documents of the same event: keeps the highest observed level and any
 * concrete alert category, so one cautious extraction never hides an emergency.
 */
export function mergeEventSignals(previous: Partial<EventSignals> | null, incoming: EventSignals): EventSignals {
  if (!previous) return { ...incoming, alertCategory: incoming.alertCategory ?? "ninguno" };
  const prevCategory = previous.alertCategory && previous.alertCategory !== "ninguno" ? previous.alertCategory : null;
  const nextCategory = incoming.alertCategory && incoming.alertCategory !== "ninguno" ? incoming.alertCategory : null;
  return {
    impacto: maxSignal(previous.impacto, incoming.impacto),
    consecuencia: maxSignal(previous.consecuencia, incoming.consecuencia),
    utilidadInmediata: maxSignal(previous.utilidadInmediata, incoming.utilidadInmediata),
    alertCategory: nextCategory ?? prevCategory ?? "ninguno",
    isStatementOnlyControversy:
      Boolean(previous.isStatementOnlyControversy ?? true) && incoming.isStatementOnlyControversy,
  };
}

export function parseEventSignals(json: string | null): EventSignals | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as Partial<EventSignals>;
    if (!parsed || typeof parsed !== "object" || !parsed.impacto) return null;
    return {
      impacto: parsed.impacto,
      consecuencia: parsed.consecuencia ?? "bajo",
      utilidadInmediata: parsed.utilidadInmediata ?? "ninguno",
      alertCategory: parsed.alertCategory ?? "ninguno",
      isStatementOnlyControversy: Boolean(parsed.isStatementOnlyControversy),
    };
  } catch {
    return null;
  }
}

/**
 * Persists verified claims & evidence into D1, recomputes every claim's deterministic state (§3.1-3.2),
 * detects substantial updates (§3.4), and recalculates importance & live-mode triggers (§3.5, §7).
 */
export async function persistExtractedDocumentIntoEvent(
  db: Database,
  input: PersistDocumentInput
): Promise<PersistDocumentOutcome> {
  const nowIso = new Date().toISOString();
  let eventId = input.clusterDecision === "mismo" && input.matchedEventId ? input.matchedEventId : "";
  let isNewEvent = false;

  if (eventId) {
    const exists = await db
      .prepare("SELECT id FROM events WHERE id = ?")
      .bind(eventId)
      .first<{ id: string }>();
    if (!exists) {
      eventId = "";
    }
  }

  if (!eventId) {
    isNewEvent = true;
    eventId = crypto.randomUUID();
    const slug = `${slugifyHeadline(input.topicHint)}-${eventId.slice(0, 6)}`;
    const initialHeadline = input.topicHint || input.doc.title;
    const initialSummary = input.doc.summary || input.doc.title;
    const initialBody = JSON.stringify([initialSummary]);

    await db
      .prepare(
        `INSERT INTO events
          (id, slug, section, headline, summary, body_json, status, signals_json,
           image_url, image_caption, image_credit, image_credit_url,
           published_at, updated_at, last_substantial_update_at)
         VALUES (?, ?, ?, ?, ?, ?, 'activo', ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        eventId,
        slug,
        input.section,
        initialHeadline,
        initialSummary,
        initialBody,
        JSON.stringify(input.signals),
        input.doc.image_url,
        input.doc.image_caption,
        input.doc.image_url ? input.doc.source_name : null,
        input.doc.image_url ? input.doc.url : null,
        input.doc.published_at || nowIso,
        nowIso,
        nowIso
      )
      .run();

    if (input.clusterDecision === "relacionado" && input.matchedEventId) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO event_relations (event_id, related_event_id, relation_type, created_at)
           VALUES (?, ?, 'relacionado', ?), (?, ?, 'relacionado', ?)`
        )
        .bind(eventId, input.matchedEventId, nowIso, input.matchedEventId, eventId, nowIso)
        .run();
    }
  }

  // Load existing claims of this event BEFORE applying new evidence
  const existingClaimsRes = await db
    .prepare("SELECT id, text, kind, speaker, state, correction_note FROM claims WHERE event_id = ?")
    .bind(eventId)
    .all<{
      id: string;
      text: string;
      kind: ClaimKind;
      speaker: string | null;
      state: ClaimState;
      correction_note: string | null;
    }>();

  const existingClaims = existingClaimsRes.results ?? [];
  const previousSnapshots: ClaimSnapshot[] = existingClaims.map((c) => ({
    id: c.id,
    text: c.text,
    kind: c.kind,
    state: c.state,
  }));

  // Insert or attach verified claims + evidence
  const claimPool = existingClaims.map((c) => ({ id: c.id, text: c.text, kind: c.kind }));

  for (const claim of input.claims) {
    const matched = findMatchingClaim(claim.textEs, claim.kind, claimPool);
    let claimId = matched?.id;

    if (!claimId) {
      claimId = crypto.randomUUID();
      await db
        .prepare(
          `INSERT INTO claims (id, event_id, text, kind, speaker, state, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'abierta', ?, ?)`
        )
        .bind(claimId, eventId, claim.textEs, claim.kind, claim.speaker, nowIso, nowIso)
        .run();
      claimPool.push({ id: claimId, text: claim.textEs, kind: claim.kind });
    }

    const evidenceId = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO evidence
          (id, claim_id, document_id, source_id, literal_quote, level, stance, is_competent, origin_key, verified_literal, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .bind(
        evidenceId,
        claimId,
        input.doc.id,
        input.doc.source_id,
        claim.literalQuote,
        claim.level,
        claim.stance,
        claim.isCompetent ? 1 : 0,
        claim.originKey,
        nowIso
      )
      .run();
  }

  // Re-evaluate ALL claims for this event deterministically (§3.1-3.2)
  const allClaimsRes = await db
    .prepare("SELECT id, text, kind, speaker, state, correction_note FROM claims WHERE event_id = ?")
    .bind(eventId)
    .all<{
      id: string;
      text: string;
      kind: ClaimKind;
      speaker: string | null;
      state: ClaimState;
      correction_note: string | null;
    }>();

  const allEvidenceRes = await db
    .prepare(
      `SELECT e.id, e.claim_id, e.document_id, e.source_id, e.literal_quote,
              e.level, e.stance, e.is_competent, e.origin_key, e.verified_literal,
              e.created_at, s.name AS source_name, d.url AS doc_url, d.published_at AS doc_published_at
       FROM evidence e
       JOIN claims c ON c.id = e.claim_id
       JOIN sources s ON s.id = e.source_id
       JOIN documents d ON d.id = e.document_id
       WHERE c.event_id = ?`
    )
    .bind(eventId)
    .all<{
      id: string;
      claim_id: string;
      document_id: string;
      source_id: string;
      literal_quote: string;
      level: EvidenceLevel;
      stance: EvidenceStance;
      is_competent: number;
      origin_key: string;
      verified_literal: number;
      created_at: string;
      source_name: string;
      doc_url: string;
      doc_published_at: string;
    }>();

  const allEvidence = allEvidenceRes.results ?? [];
  const evidenceByClaim = new Map<string, EvidenceInput[]>();
  const distinctDocs = new Set<string>();
  const distinctOrigins = new Set<string>();
  const recent15MinOrigins = new Set<string>();
  const fifteenMinAgoMs = Date.now() - 15 * 60 * 1000;
  let hasCompetentASupport = false;

  for (const row of allEvidence) {
    distinctDocs.add(row.document_id);
    distinctOrigins.add(row.origin_key);
    // §7 convergence: independent origins PUBLISHED in the last 15 minutes (not merely processed now)
    if (Date.parse(row.doc_published_at) >= fifteenMinAgoMs) {
      recent15MinOrigins.add(row.origin_key);
    }
    const list = evidenceByClaim.get(row.claim_id) ?? [];
    list.push({
      id: row.id,
      sourceId: row.source_id,
      documentId: row.document_id,
      literalQuote: row.literal_quote,
      level: row.level,
      stance: row.stance,
      isCompetent: row.is_competent === 1,
      originKey: row.origin_key,
      verifiedLiteral: row.verified_literal === 1,
    });
    evidenceByClaim.set(row.claim_id, list);
  }

  const nextSnapshots: ClaimSnapshot[] = [];
  let confirmedCount = 0;
  let openCount = 0;
  let disputedCount = 0;

  for (const claim of allClaimsRes.results ?? []) {
    const evalResult = evaluateClaimState({
      id: claim.id,
      text: claim.text,
      kind: claim.kind,
      speaker: claim.speaker,
      manualCorrection: claim.correction_note
        ? { note: claim.correction_note, time: nowIso }
        : null,
      evidence: evidenceByClaim.get(claim.id) ?? [],
    });

    if (evalResult.hasCompetentASupport) hasCompetentASupport = true;
    if (evalResult.state === "confirmada") confirmedCount += 1;
    if (evalResult.state === "abierta") openCount += 1;
    if (evalResult.state === "en_disputa") disputedCount += 1;

    nextSnapshots.push({
      id: claim.id,
      text: claim.text,
      kind: claim.kind,
      state: evalResult.state,
    });

    if (evalResult.state !== claim.state) {
      await db
        .prepare("UPDATE claims SET state = ?, updated_at = ? WHERE id = ?")
        .bind(evalResult.state, nowIso, claim.id)
        .run();

      await db
        .prepare(
          `INSERT INTO claim_history (id, claim_id, previous_state, next_state, reason, changed_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), claim.id, claim.state, evalResult.state, evalResult.reason, nowIso)
        .run();
    }
  }

  // Detect substantial update (§3.4)
  const substantial = detectSubstantialUpdate(previousSnapshots, nextSnapshots);
  const isSubstantial = isNewEvent || substantial.isSubstantial;

  // Merge signals with existing event signals (preserve highest observed impact/consequence/urgency)
  const eventRow = await db
    .prepare(
      `SELECT signals_json, image_url, image_credit, last_substantial_update_at,
              (SELECT CASE WHEN d.detected_origin IS NOT NULL THEN 1 ELSE 0 END
               FROM documents d WHERE d.url = events.image_credit_url) AS image_credit_wire
       FROM events WHERE id = ?`
    )
    .bind(eventId)
    .first<{
      signals_json: string | null;
      image_url: string | null;
      image_credit: string | null;
      last_substantial_update_at: string;
      image_credit_wire: number | null;
    }>();

  // A brand-new event was inserted with the incoming signals, so there is nothing to merge yet
  const mergedSignals = mergeEventSignals(
    isNewEvent ? null : parseEventSignals(eventRow?.signals_json ?? null),
    input.signals
  );

  const lastSubstantialIso = isSubstantial
    ? nowIso
    : eventRow?.last_substantial_update_at || nowIso;

  const hoursSinceUpdate = Math.max(
    0,
    (Date.now() - Date.parse(lastSubstantialIso)) / (1000 * 60 * 60)
  );

  const importance = computeImportanceScore({
    impacto: mergedSignals.impacto,
    consecuencia: mergedSignals.consecuencia,
    utilidadInmediata: mergedSignals.utilidadInmediata,
    alertCategory: mergedSignals.alertCategory ?? null,
    independentOrigins: Math.max(1, distinctOrigins.size),
    hoursSinceLastUpdate: hoursSinceUpdate,
    hasConfirmedClaim: confirmedCount > 0,
    isStatementOnlyControversy: mergedSignals.isStatementOnlyControversy && confirmedCount === 0,
  });

  const liveTrigger = shouldActivateLiveMode({
    hasHighUrgencyLevelAAlert: importance.qualifiesForAlert && hasCompetentASupport,
    newIndependentOriginsInLast15Min: recent15MinOrigins.size,
    impacto: mergedSignals.impacto,
  });

  // §7: live mode cools down after 60-90 min without substantial updates; each one extends it
  const liveUntilIso = new Date(Date.now() + LIVE_MODE_COOLDOWN_MINUTES * 60 * 1000).toISOString();

  // Keep the first photo: documents are persisted best-first (official, first-hand, with image),
  // so later documents (often side angles of the story) never replace a representative picture.
  // A wire photo is upgraded only by a first-hand outlet's photo (§4.3).
  // The photo must belong to this story: a side article (e.g. a debate piece that mentions
  // pensions) carries a picture of something else.
  const currentFromWire = Boolean(eventRow?.image_url) && eventRow?.image_credit_wire === 1;
  const shouldUpdateImage =
    Boolean(input.doc.image_url) &&
    imageMatchesTopic(input.doc.title, input.topicHint) &&
    (!eventRow?.image_url || (currentFromWire && !input.doc.detected_origin));

  await db
    .prepare(
      `UPDATE events
       SET signals_json = ?,
           importance_score = ?,
           is_alert = ?,
           alert_short_title = CASE WHEN ? = 1 THEN COALESCE(alert_short_title, headline) ELSE alert_short_title END,
           alert_source_label = CASE WHEN ? = 1 THEN COALESCE(alert_source_label, ?) ELSE alert_source_label END,
           live_mode = CASE WHEN ? = 1 THEN 1 ELSE live_mode END,
           live_mode_until = CASE WHEN ? = 1 OR (live_mode = 1 AND ? = 1) THEN ? ELSE live_mode_until END,
           sources_count = ?,
           independent_origins = ?,
           open_questions_count = ?,
           disputed_count = ?,
           image_url = CASE WHEN ? = 1 THEN ? ELSE image_url END,
           image_caption = CASE WHEN ? = 1 THEN ? ELSE image_caption END,
           image_credit = CASE WHEN ? = 1 THEN ? ELSE image_credit END,
           image_credit_url = CASE WHEN ? = 1 THEN ? ELSE image_credit_url END,
           updated_at = ?,
           last_substantial_update_at = ?
       WHERE id = ?`
    )
    .bind(
      JSON.stringify(mergedSignals),
      importance.score,
      importance.qualifiesForAlert ? 1 : 0,
      importance.qualifiesForAlert ? 1 : 0,
      importance.qualifiesForAlert ? 1 : 0,
      input.doc.source_name,
      liveTrigger.activate ? 1 : 0,
      liveTrigger.activate ? 1 : 0,
      isSubstantial ? 1 : 0,
      liveUntilIso,
      Math.max(1, distinctDocs.size),
      Math.max(1, distinctOrigins.size),
      openCount,
      disputedCount,
      shouldUpdateImage ? 1 : 0,
      input.doc.image_url,
      shouldUpdateImage ? 1 : 0,
      input.doc.image_caption,
      shouldUpdateImage ? 1 : 0,
      input.doc.source_name,
      shouldUpdateImage ? 1 : 0,
      input.doc.url,
      nowIso,
      lastSubstantialIso,
      eventId
    )
    .run();

  if (isSubstantial) {
    const timelineSummary = isNewEvent
      ? `${input.doc.source_name} informa sobre ${input.topicHint}.`
      : substantial.reasons[0] || `Actualización confirmada con información de ${input.doc.source_name}.`;

    await db
      .prepare(
        `INSERT INTO timeline_events (id, event_id, occurred_at, kind, summary, proof_label, proof_url)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        eventId,
        nowIso,
        isNewEvent ? "novedad" : "cambio_estado",
        timelineSummary,
        input.doc.source_name,
        input.doc.url
      )
      .run();
  }

  return {
    eventId,
    isNewEvent,
    isSubstantialUpdate: isSubstantial,
    substantialReasons: substantial.reasons,
    importanceScore: importance.score,
    qualifiesForAlert: importance.qualifiesForAlert,
    activatedLiveMode: liveTrigger.activate,
  };
}

export interface ReconcilableClaim {
  id: string;
  text: string;
  kind: ClaimKind;
  speaker: string | null;
  origins: string[];
}

/** Claims of an event with the independent origins backing each one (for §3.1 corroboration). */
export async function getEventClaimsWithOrigins(db: Database, eventId: string): Promise<ReconcilableClaim[]> {
  const res = await db
    .prepare(
      `SELECT c.id, c.text, c.kind, c.speaker, GROUP_CONCAT(DISTINCT e.origin_key) AS origins
       FROM claims c
       LEFT JOIN evidence e ON e.claim_id = c.id
       WHERE c.event_id = ? AND c.state != 'corregida'
       GROUP BY c.id
       ORDER BY c.created_at ASC`
    )
    .bind(eventId)
    .all<{ id: string; text: string; kind: ClaimKind; speaker: string | null; origins: string | null }>();
  return (res.results ?? []).map((r) => ({
    id: r.id,
    text: r.text,
    kind: r.kind,
    speaker: r.speaker,
    origins: r.origins ? r.origins.split(",") : [],
  }));
}

/**
 * Merges groups of equivalent claims into their oldest member, moving all evidence so the rules
 * engine can count independent origins together. Returns how many claims were absorbed.
 */
export async function mergeEquivalentClaims(
  db: Database,
  eventId: string,
  groups: string[][]
): Promise<number> {
  const statements: Statement[] = [];
  let absorbed = 0;
  for (const group of groups) {
    const [canonical, ...others] = group;
    if (!canonical || others.length === 0) continue;
    for (const other of others) {
      statements.push(
        db.prepare("UPDATE evidence SET claim_id = ? WHERE claim_id = ?").bind(canonical, other),
        db.prepare("UPDATE claim_history SET claim_id = ? WHERE claim_id = ?").bind(canonical, other),
        db.prepare("DELETE FROM claims WHERE id = ? AND event_id = ?").bind(other, eventId)
      );
      absorbed += 1;
    }
  }
  if (statements.length > 0) await db.batch(statements);
  return absorbed;
}

export interface ReevaluationOutcome {
  stateChanges: Array<{ text: string; from: ClaimState; to: ClaimState }>;
  confirmedCount: number;
  isSubstantialUpdate: boolean;
  importanceScore: number;
}

/**
 * Re-runs the deterministic rules engine (§3.1-3.2) over every claim of an event after its evidence
 * changed (e.g. equivalent claims merged), updating states, counters, importance and the timeline.
 */
export async function reevaluateEventClaims(db: Database, eventId: string): Promise<ReevaluationOutcome> {
  const nowIso = new Date().toISOString();

  const [claimsRes, evidenceRes, eventRow] = await Promise.all([
    db
      .prepare("SELECT id, text, kind, speaker, state, correction_note FROM claims WHERE event_id = ?")
      .bind(eventId)
      .all<{
        id: string;
        text: string;
        kind: ClaimKind;
        speaker: string | null;
        state: ClaimState;
        correction_note: string | null;
      }>(),
    db
      .prepare(
        `SELECT e.id, e.claim_id, e.document_id, e.source_id, e.literal_quote, e.level, e.stance,
                e.is_competent, e.origin_key, e.verified_literal, s.name AS source_name, d.url AS doc_url
         FROM evidence e
         JOIN claims c ON c.id = e.claim_id
         JOIN sources s ON s.id = e.source_id
         JOIN documents d ON d.id = e.document_id
         WHERE c.event_id = ?`
      )
      .bind(eventId)
      .all<{
        id: string;
        claim_id: string;
        document_id: string;
        source_id: string;
        literal_quote: string;
        level: EvidenceLevel;
        stance: EvidenceStance;
        is_competent: number;
        origin_key: string;
        verified_literal: number;
        source_name: string;
        doc_url: string;
      }>(),
    db
      .prepare("SELECT signals_json, independent_origins, last_substantial_update_at FROM events WHERE id = ?")
      .bind(eventId)
      .first<{ signals_json: string | null; independent_origins: number; last_substantial_update_at: string }>(),
  ]);

  const evidenceByClaim = new Map<string, EvidenceInput[]>();
  const proofByClaim = new Map<string, { label: string; url: string }>();
  for (const row of evidenceRes.results ?? []) {
    const list = evidenceByClaim.get(row.claim_id) ?? [];
    list.push({
      id: row.id,
      sourceId: row.source_id,
      documentId: row.document_id,
      literalQuote: row.literal_quote,
      level: row.level,
      stance: row.stance,
      isCompetent: row.is_competent === 1,
      originKey: row.origin_key,
      verifiedLiteral: row.verified_literal === 1,
    });
    evidenceByClaim.set(row.claim_id, list);
    if (!proofByClaim.has(row.claim_id) || row.level === "A") {
      proofByClaim.set(row.claim_id, { label: row.source_name, url: row.doc_url });
    }
  }

  const previous: ClaimSnapshot[] = [];
  const next: ClaimSnapshot[] = [];
  const stateChanges: ReevaluationOutcome["stateChanges"] = [];
  const statements: Statement[] = [];
  let confirmedCount = 0;
  let openCount = 0;
  let disputedCount = 0;
  let lastConfirmedProof: { label: string; url: string } | undefined;

  for (const claim of claimsRes.results ?? []) {
    const result = evaluateClaimState({
      id: claim.id,
      text: claim.text,
      kind: claim.kind,
      speaker: claim.speaker,
      manualCorrection: claim.correction_note ? { note: claim.correction_note, time: nowIso } : null,
      evidence: evidenceByClaim.get(claim.id) ?? [],
    });

    previous.push({ id: claim.id, text: claim.text, kind: claim.kind, state: claim.state });
    next.push({ id: claim.id, text: claim.text, kind: claim.kind, state: result.state });
    if (result.state === "confirmada") confirmedCount += 1;
    if (result.state === "abierta") openCount += 1;
    if (result.state === "en_disputa") disputedCount += 1;

    if (result.state !== claim.state) {
      stateChanges.push({ text: claim.text, from: claim.state, to: result.state });
      if (result.state === "confirmada") lastConfirmedProof = proofByClaim.get(claim.id);
      statements.push(
        db.prepare("UPDATE claims SET state = ?, updated_at = ? WHERE id = ?").bind(result.state, nowIso, claim.id),
        db
          .prepare(
            `INSERT INTO claim_history (id, claim_id, previous_state, next_state, reason, changed_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .bind(crypto.randomUUID(), claim.id, claim.state, result.state, result.reason, nowIso)
      );
    }
  }

  const substantial = detectSubstantialUpdate(previous, next);
  const signals = parseEventSignals(eventRow?.signals_json ?? null);
  const lastSubstantialIso = substantial.isSubstantial
    ? nowIso
    : eventRow?.last_substantial_update_at || nowIso;
  const importance = computeImportanceScore({
    impacto: signals?.impacto ?? "bajo",
    consecuencia: signals?.consecuencia ?? "bajo",
    utilidadInmediata: signals?.utilidadInmediata ?? "ninguno",
    alertCategory: signals?.alertCategory ?? null,
    independentOrigins: Math.max(1, eventRow?.independent_origins ?? 1),
    hoursSinceLastUpdate: Math.max(0, (Date.now() - Date.parse(lastSubstantialIso)) / 3_600_000),
    hasConfirmedClaim: confirmedCount > 0,
    isStatementOnlyControversy: Boolean(signals?.isStatementOnlyControversy) && confirmedCount === 0,
  });

  statements.push(
    db
      .prepare(
        `UPDATE events
         SET open_questions_count = ?, disputed_count = ?, importance_score = ?, is_alert = ?,
             updated_at = ?, last_substantial_update_at = ?
         WHERE id = ?`
      )
      .bind(
        openCount,
        disputedCount,
        importance.score,
        importance.qualifiesForAlert ? 1 : 0,
        nowIso,
        lastSubstantialIso,
        eventId
      )
  );

  if (substantial.isSubstantial) {
    const newlyConfirmed = stateChanges.filter((c) => c.to === "confirmada").length;
    const summary =
      newlyConfirmed > 0
        ? `${newlyConfirmed === 1 ? "Queda confirmada una afirmación" : `Quedan confirmadas ${newlyConfirmed} afirmaciones`} al coincidir fuentes independientes.`
        : substantial.reasons[0] || "Cambio en el estado de las afirmaciones.";
    statements.push(
      db
        .prepare(
          `INSERT INTO timeline_events (id, event_id, occurred_at, kind, summary, proof_label, proof_url)
           VALUES (?, ?, ?, 'cambio_estado', ?, ?, ?)`
        )
        .bind(
          crypto.randomUUID(),
          eventId,
          nowIso,
          summary,
          lastConfirmedProof?.label ?? null,
          lastConfirmedProof?.url ?? null
        )
    );
  }

  await db.batch(statements);

  return {
    stateChanges,
    confirmedCount,
    isSubstantialUpdate: substantial.isSubstantial,
    importanceScore: importance.score,
  };
}

export interface EventDraftContext {
  eventId: string;
  section: SectionSlug;
  currentHeadline: string;
  claims: Array<{
    text: string;
    kind: ClaimKind;
    speaker: string | null;
    state: ClaimState;
    sources: string[];
  }>;
}

/**
 * Loads ONLY evaluated claims (never raw source articles) for isolated Step 7 drafting (§3.2).
 */
export async function getEventDraftContext(
  db: Database,
  eventId: string
): Promise<EventDraftContext | null> {
  const ev = await db
    .prepare("SELECT id, section, headline FROM events WHERE id = ?")
    .bind(eventId)
    .first<{ id: string; section: SectionSlug; headline: string }>();

  if (!ev) return null;

  const claimsRes = await db
    .prepare(
      `SELECT c.id, c.text, c.kind, c.speaker, c.state,
              GROUP_CONCAT(DISTINCT s.name) AS source_names
       FROM claims c
       LEFT JOIN evidence e ON e.claim_id = c.id AND e.verified_literal = 1
       LEFT JOIN sources s ON s.id = e.source_id
       WHERE c.event_id = ?
       GROUP BY c.id
       ORDER BY CASE c.state
         WHEN 'confirmada' THEN 1
         WHEN 'en_disputa' THEN 2
         WHEN 'atribuida' THEN 3
         WHEN 'abierta' THEN 4
         ELSE 5
       END`
    )
    .bind(eventId)
    .all<{
      id: string;
      text: string;
      kind: ClaimKind;
      speaker: string | null;
      state: ClaimState;
      source_names: string | null;
    }>();

  return {
    eventId: ev.id,
    section: ev.section,
    currentHeadline: ev.headline,
    claims: (claimsRes.results ?? []).map((row) => ({
      text: row.text,
      kind: row.kind,
      speaker: row.speaker,
      state: row.state,
      sources: row.source_names ? row.source_names.split(",") : [],
    })),
  };
}

export async function applyDraftedEventCopy(
  db: Database,
  eventId: string,
  draft: {
    headline: string;
    summary: string;
    bodyParagraphs: string[];
    whyHere: string;
    updateSentence: string;
  }
): Promise<void> {
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `UPDATE events
       SET headline = ?,
           summary = ?,
           body_json = ?,
           why_here = ?,
           alert_short_title = ?,
           updated_at = ?,
           drafted_at = ?
       WHERE id = ?`
    )
    .bind(
      draft.headline,
      draft.summary,
      JSON.stringify(draft.bodyParagraphs),
      draft.whyHere,
      draft.headline,
      nowIso,
      nowIso,
      eventId
    )
    .run();

  // Update the latest timeline entry with the clean journalistic update sentence
  const latestTimeline = await db
    .prepare(
      `SELECT id FROM timeline_events WHERE event_id = ? ORDER BY occurred_at DESC LIMIT 1`
    )
    .bind(eventId)
    .first<{ id: string }>();

  if (latestTimeline) {
    await db
      .prepare("UPDATE timeline_events SET summary = ? WHERE id = ?")
      .bind(draft.updateSentence, latestTimeline.id)
      .run();
  }
}

export async function getActiveLiveEvents(
  db: Database
): Promise<Array<{ id: string; headline: string; live_mode_until: string | null }>> {
  const nowIso = new Date().toISOString();
  const result = await db
    .prepare(
      `SELECT id, headline, live_mode_until
       FROM events
       WHERE status = 'activo' AND live_mode = 1 AND (live_mode_until IS NULL OR live_mode_until > ?)`
    )
    .bind(nowIso)
    .all<{ id: string; headline: string; live_mode_until: string | null }>();

  return result.results ?? [];
}

export async function expireStaleLiveEvents(db: Database): Promise<number> {
  const nowIso = new Date().toISOString();
  const res = await db
    .prepare(
      `UPDATE events
       SET live_mode = 0
       WHERE live_mode = 1 AND live_mode_until IS NOT NULL AND live_mode_until <= ?`
    )
    .bind(nowIso)
    .run();

  return res.meta.changes ?? 0;
}

/** Story files («ficha/<id>.json», §8) live for 3 days so links keep working after they leave the edition. */
const STORY_TTL_SECONDS = 3 * 24 * 60 * 60;

/**
 * Splits the edition for the read path: the edition JSON carries full stories only for what the
 * front page and sections show; every story (including «El resto del día») is also stored as its
 * own KV entry so it can be opened on demand.
 */
export function splitEditionForPublication(snapshot: EditionSnapshot): {
  edition: EditionSnapshot;
  stories: EditionStoryView[];
} {
  const all = snapshot.storiesById ?? {};
  const referenced = new Set<string>([
    ...snapshot.featured.map((s) => s.id),
    ...snapshot.compact.map((s) => s.id),
    ...snapshot.alerts.map((a) => a.storyId),
    ...Object.values(snapshot.sections ?? {}).flat(),
  ]);
  const storiesById: Record<string, EditionStoryView> = {};
  for (const id of referenced) {
    if (all[id]) storiesById[id] = toLightStory(all[id]);
  }
  return {
    edition: { ...snapshot, featured: snapshot.featured.map(toLightStory), storiesById },
    stories: Object.values(all),
  };
}

/** Disputed and open questions shown per section; text only, quotes stay in the full story. */
const OPEN_QUESTIONS_PER_STORY = 3;

/** What a list needs from a story; the rest (claims, quotes, timeline, sources) loads on open. */
export function toLightStory(story: EditionStoryView): EditionStoryView {
  const openQuestions = [
    ...story.claims.enDisputa.map((c) => ({ state: "en-disputa" as const, text: c.text })),
    ...story.claims.abierto.map((c) => ({ state: "abierto" as const, text: c.text })),
  ].slice(0, OPEN_QUESTIONS_PER_STORY);
  return {
    ...story,
    isPartial: true,
    claimCounts: {
      confirmado: story.claims.confirmado.length,
      segun: story.claims.segun.length,
      enDisputa: story.claims.enDisputa.length,
      abierto: story.claims.abierto.length,
    },
    openQuestions,
    timelineCount: story.timeline.length,
    body: [],
    claims: { confirmado: [], segun: [], enDisputa: [], abierto: [] },
    timeline: [],
    sources: { oficiales: [], propia: [], teletipo: [] },
    related: [],
  };
}

export async function publishEditionSnapshot(
  ctx: Pick<AppContext, "db" | "kv" | "blobs">,
  snapshot: EditionSnapshot
): Promise<void> {
  const { edition, stories } = splitEditionForPublication(snapshot);
  const json = JSON.stringify(edition);
  const r2Key = `editions/${snapshot.editionId}.json`;

  await Promise.all([
    // Edition history is an archive: kept in the blob store when available (the live edition is in KV)
    ctx.blobs
      ? ctx.blobs.put(r2Key, json, { contentType: "application/json; charset=utf-8" })
      : Promise.resolve(),
    ctx.kv.put("edition:latest", json),
    ...stories.map((story) =>
      ctx.kv.put(`story:${story.id}`, JSON.stringify(story), { ttlSeconds: STORY_TTL_SECONDS })
    ),
    ctx.db.prepare(
      `INSERT OR REPLACE INTO editions (id, published_at, snapshot_r2_key, stories_count, sources_count, long_gap_summary)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(
        snapshot.editionId,
        snapshot.publishedAtIso,
        ctx.blobs ? r2Key : "",
        snapshot.featured.length + snapshot.compact.length,
        snapshot.totalSources,
        snapshot.sinceLastVisit.longGapSummary
      )
      .run(),
  ]);
}

async function getJson<T>(kv: AppContext["kv"], key: string): Promise<T | null> {
  const raw = await kv.get(key);
  return raw ? (JSON.parse(raw) as T) : null;
}

export async function getLatestEditionSnapshot(ctx: Pick<AppContext, "kv">): Promise<EditionSnapshot | null> {
  return getJson<EditionSnapshot>(ctx.kv, "edition:latest");
}

export async function getStoryFromLatestEdition(
  ctx: Pick<AppContext, "kv">,
  storyId: string
): Promise<EditionStoryView | null> {
  const edition = await getLatestEditionSnapshot(ctx);
  // Full story file first (the edition only carries light versions)
  const full = await getJson<EditionStoryView>(ctx.kv, `story:${storyId}`);
  if (full) return full;
  // Editions published before story files existed (and the local demo) carry full stories
  return edition?.featured.find((s) => s.id === storyId) ?? edition?.storiesById?.[storyId] ?? null;
}

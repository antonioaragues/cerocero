import type {
  ClaimKind,
  ClaimState,
  EditionAlertView,
  EditionClaimView,
  EditionCompactView,
  EditionSnapshot,
  EditionStoryView,
  Env,
  EvidenceInput,
  EvidenceLevel,
  EvidenceStance,
  ParsedFeedItem,
  SectionSlug,
  SignalLevel,
  SourceConfig,
} from "../types.ts";
import { SOURCE_CATALOG } from "../sources/catalog.ts";
import { findMatchingClaim, slugifyHeadline } from "../verification/clustering.ts";
import {
  detectSubstantialUpdate,
  evaluateClaimState,
  type ClaimSnapshot,
} from "../verification/rules.ts";
import {
  computeImportanceScore,
  IMPORTANCE_WEIGHTS,
  shouldActivateLiveMode,
} from "../verification/scoring.ts";

/**
 * D1 + R2 + KV editorial persistence and dynamic EditionSnapshot builder.
 */

const SECTION_LABELS: Record<SectionSlug, string> = {
  nacional: "Nacional",
  internacional: "Internacional",
  economia: "Economía",
};

function formatTimeMadrid(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "00:00";
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function formatDateMadrid(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const formatted = new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export async function seedSourceCatalog(db: D1Database): Promise<void> {
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO sources
      (id, name, kind, default_level, section_hint, language, feed_url, site_url, tier, is_paywalled)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  await db.batch(
    SOURCE_CATALOG.map((s) =>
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
    )
  );
}

export async function getSourceFetchHeaders(
  db: D1Database,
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
  db: D1Database,
  sourceId: string,
  etag: string | null,
  lastModified: string | null
): Promise<void> {
  await db
    .prepare(
      `UPDATE sources
       SET etag = ?, last_modified = ?, last_fetched_at = ?
       WHERE id = ?`
    )
    .bind(etag, lastModified, new Date().toISOString(), sourceId)
    .run();
}

export async function storeIngestedDocument(
  env: Env,
  source: SourceConfig,
  item: ParsedFeedItem
): Promise<{ id: string; inserted: boolean; r2Key: string }> {
  const existing = await env.DB.prepare("SELECT id, r2_key FROM documents WHERE url = ?")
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
  const r2Key = `raw/${source.id}/${nowIso.slice(0, 10)}/${id}.txt`;

  await env.RAW_DOCS.put(r2Key, item.content, {
    customMetadata: {
      sourceId: source.id,
      url: item.url,
      language: source.language,
      publishedAt: item.publishedAt,
    },
  });

  await env.DB.prepare(
    `INSERT INTO documents
      (id, source_id, url, title, summary, language, published_at, fetched_at, r2_key, detected_origin, image_url, image_caption, processed)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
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
      item.imageCaption ?? null
    )
    .run();

  return { id, inserted: true, r2Key };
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

export async function getUnprocessedDocuments(
  db: D1Database,
  limit = 72,
  maxPerSource = 5
): Promise<UnprocessedDocumentRow[]> {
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
         WHERE d.processed = 0
       )
       SELECT id, source_id, source_name, source_kind, default_level, site_url,
              url, title, summary, language, published_at, r2_key, detected_origin,
              image_url, image_caption
       FROM ranked
       WHERE rn <= ?
       ORDER BY rn ASC, published_at DESC
       LIMIT ?`
    )
    .bind(maxPerSource, limit)
    .all<UnprocessedDocumentRow>();

  return res.results ?? [];
}

export async function resetLocalEditorialState(env: Env): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM timeline_events"),
    env.DB.prepare("DELETE FROM claim_history"),
    env.DB.prepare("DELETE FROM evidence"),
    env.DB.prepare("DELETE FROM claims"),
    env.DB.prepare("DELETE FROM event_relations"),
    env.DB.prepare("DELETE FROM events"),
    env.DB.prepare("DELETE FROM editions"),
    env.DB.prepare("UPDATE documents SET processed = 0"),
    env.DB.prepare("UPDATE sources SET etag = NULL, last_modified = NULL"),
  ]);
  await env.EDITION_KV.delete("edition:latest");
}

export async function getRecentActiveEvents(
  db: D1Database,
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
  signals: {
    impacto: SignalLevel;
    consecuencia: SignalLevel;
    utilidadInmediata: SignalLevel;
    isStatementOnlyControversy: boolean;
  };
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

const SIGNAL_RANK: Record<SignalLevel, number> = {
  ninguno: 0,
  bajo: 1,
  medio: 2,
  alto: 3,
};

function maxSignal(a: SignalLevel, b: SignalLevel): SignalLevel {
  return SIGNAL_RANK[a] >= SIGNAL_RANK[b] ? a : b;
}

/**
 * Persists verified claims & evidence into D1, recomputes every claim's deterministic state (§3.1-3.2),
 * detects substantial updates (§3.4), and recalculates importance & live-mode triggers (§3.5, §7).
 */
export async function persistExtractedDocumentIntoEvent(
  db: D1Database,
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
              e.created_at, s.name AS source_name, d.url AS doc_url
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
    if (Date.parse(row.created_at) >= fifteenMinAgoMs) {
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
      `SELECT signals_json, image_url, image_credit, last_substantial_update_at
       FROM events WHERE id = ?`
    )
    .bind(eventId)
    .first<{
      signals_json: string | null;
      image_url: string | null;
      image_credit: string | null;
      last_substantial_update_at: string;
    }>();

  let mergedSignals = { ...input.signals };
  if (eventRow?.signals_json) {
    try {
      const prevSig = JSON.parse(eventRow.signals_json) as typeof input.signals;
      mergedSignals = {
        impacto: maxSignal(prevSig.impacto, input.signals.impacto),
        consecuencia: maxSignal(prevSig.consecuencia, input.signals.consecuencia),
        utilidadInmediata: maxSignal(prevSig.utilidadInmediata, input.signals.utilidadInmediata),
        isStatementOnlyControversy:
          prevSig.isStatementOnlyControversy && input.signals.isStatementOnlyControversy,
      };
    } catch {
      // Keep incoming signals if previous JSON is invalid
    }
  }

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

  const liveUntilIso = liveTrigger.activate
    ? new Date(Date.now() + 90 * 60 * 1000).toISOString()
    : null;

  // Prefer photo from original reporting (non-wire) over wire copy (§4.3)
  const shouldUpdateImage =
    Boolean(input.doc.image_url) &&
    (!eventRow?.image_url || !input.doc.detected_origin);

  await db
    .prepare(
      `UPDATE events
       SET signals_json = ?,
           importance_score = ?,
           is_alert = ?,
           alert_short_title = CASE WHEN ? = 1 THEN COALESCE(alert_short_title, headline) ELSE 0 END,
           alert_source_label = CASE WHEN ? = 1 THEN COALESCE(alert_source_label, ?) ELSE alert_source_label END,
           live_mode = CASE WHEN ? = 1 THEN 1 ELSE live_mode END,
           live_mode_until = CASE WHEN ? = 1 THEN ? ELSE live_mode_until END,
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
  db: D1Database,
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
  db: D1Database,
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
           alert_short_title = CASE WHEN is_alert = 1 THEN ? ELSE alert_short_title END,
           updated_at = ?
       WHERE id = ?`
    )
    .bind(
      draft.headline,
      draft.summary,
      JSON.stringify(draft.bodyParagraphs),
      draft.whyHere,
      draft.headline,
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

function buildStoryMetaLine(row: {
  sources_count: number;
  independent_origins: number;
  open_questions_count: number;
  disputed_count: number;
}): string {
  const srcPart = `${row.sources_count} ${row.sources_count === 1 ? "fuente" : "fuentes"}`;
  if (row.disputed_count > 0) {
    return `${srcPart} · ${row.disputed_count} ${
      row.disputed_count === 1 ? "cuestión en disputa" : "cuestiones en disputa"
    }`;
  }
  if (row.open_questions_count > 0) {
    return `${srcPart} · ${row.open_questions_count} ${
      row.open_questions_count === 1 ? "cuestión abierta" : "cuestiones abiertas"
    }`;
  }
  return `${srcPart} · ${row.independent_origins} ${
    row.independent_origins === 1 ? "origen independiente" : "orígenes independientes"
  }`;
}

/**
 * Builds a complete, live EditionSnapshot strictly from D1 records (§4.1 & §4.2).
 * Returns null if no active events exist yet in D1.
 */
export async function buildEditionSnapshotFromD1(
  db: D1Database,
  longGapSummaryOverride?: string
): Promise<EditionSnapshot | null> {
  const cutoffIso = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString();

  const eventsRes = await db
    .prepare(
      `SELECT *
       FROM events
       WHERE status = 'activo' AND updated_at >= ?
       ORDER BY importance_score DESC, last_substantial_update_at DESC
       LIMIT 30`
    )
    .bind(cutoffIso)
    .all<{
      id: string;
      slug: string;
      section: SectionSlug;
      headline: string;
      summary: string;
      body_json: string;
      why_here: string | null;
      is_alert: number;
      alert_short_title: string | null;
      alert_source_label: string | null;
      importance_score: number;
      image_url: string | null;
      image_caption: string | null;
      image_credit: string | null;
      image_credit_url: string | null;
      sources_count: number;
      independent_origins: number;
      open_questions_count: number;
      disputed_count: number;
      published_at: string;
      updated_at: string;
      last_substantial_update_at: string;
    }>();

  const events = eventsRes.results ?? [];
  if (events.length === 0) return null;

  const nowIso = new Date().toISOString();
  const storiesById: Record<string, EditionStoryView> = {};

  for (const ev of events) {
    const claimsRes = await db
      .prepare(
        `SELECT c.id, c.text, c.state, c.correction_note,
                e.literal_quote, e.level, e.is_competent, s.name AS source_name, d.url AS doc_url
         FROM claims c
         LEFT JOIN evidence e ON e.claim_id = c.id AND e.verified_literal = 1
         LEFT JOIN sources s ON s.id = e.source_id
         LEFT JOIN documents d ON d.id = e.document_id
         WHERE c.event_id = ?
         ORDER BY c.created_at ASC`
      )
      .bind(ev.id)
      .all<{
        id: string;
        text: string;
        state: ClaimState;
        correction_note: string | null;
        literal_quote: string | null;
        level: EvidenceLevel | null;
        is_competent: number | null;
        source_name: string | null;
        doc_url: string | null;
      }>();

    // Group rows by claim ID to avoid duplicate claim cards when multiple proofs exist
    const seenClaims = new Map<
      string,
      {
        text: string;
        state: ClaimState;
        correctionNote: string | null;
        sources: string[];
        proofUrl: string;
        quote?: string;
        level?: EvidenceLevel | null;
      }
    >();

    for (const row of claimsRes.results ?? []) {
      const existing = seenClaims.get(row.id);
      if (!existing) {
        seenClaims.set(row.id, {
          text: row.text,
          state: row.state,
          correctionNote: row.correction_note,
          sources: row.source_name ? [row.source_name] : [],
          proofUrl: row.doc_url || "#",
          quote: row.literal_quote || undefined,
          level: row.level,
        });
      } else if (row.source_name && !existing.sources.includes(row.source_name)) {
        existing.sources.push(row.source_name);
      }
    }

    const groupedClaims = {
      confirmado: [] as EditionClaimView[],
      segun: [] as EditionClaimView[],
      enDisputa: [] as EditionClaimView[],
      abierto: [] as EditionClaimView[],
    };

    let correctionNote: { time: string; text: string } | undefined;

    for (const item of seenClaims.values()) {
      const proofLabel =
        item.sources.length > 0
          ? `${item.sources.join(" · ")}${item.level === "A" ? " (nivel A)" : ""}`
          : "Sin fuente concluyente";

      const view: EditionClaimView = {
        text: item.text,
        proofLabel,
        proofUrl: item.proofUrl,
        quote: item.quote,
      };

      if (item.state === "confirmada") groupedClaims.confirmado.push(view);
      else if (item.state === "atribuida") groupedClaims.segun.push(view);
      else if (item.state === "en_disputa" || item.state === "desmentida") {
        groupedClaims.enDisputa.push(view);
      } else if (item.state === "abierta") groupedClaims.abierto.push(view);
      else if (item.state === "corregida" && item.correctionNote) {
        correctionNote = {
          time: formatTimeMadrid(ev.updated_at),
          text: item.correctionNote,
        };
      }
    }

    const timelineRes = await db
      .prepare(
        `SELECT occurred_at, kind, summary, proof_label
         FROM timeline_events
         WHERE event_id = ?
         ORDER BY occurred_at DESC
         LIMIT 12`
      )
      .bind(ev.id)
      .all<{
        occurred_at: string;
        kind: string;
        summary: string;
        proof_label: string | null;
      }>();

    const timeline = (timelineRes.results ?? []).map((t) => ({
      time: formatTimeMadrid(t.occurred_at),
      text: t.summary,
      proof: t.proof_label || "Fuente verificada",
      isCorrection: t.kind === "correccion",
    }));

    const sourcesRes = await db
      .prepare(
        `SELECT DISTINCT s.name, s.kind, d.title, d.url, d.detected_origin
         FROM evidence e
         JOIN claims c ON c.id = e.claim_id
         JOIN documents d ON d.id = e.document_id
         JOIN sources s ON s.id = e.source_id
         WHERE c.event_id = ?`
      )
      .bind(ev.id)
      .all<{
        name: string;
        kind: string;
        title: string;
        url: string;
        detected_origin: string | null;
      }>();

    const oficiales: Array<{ name: string; detail: string; url: string }> = [];
    const propia: Array<{ name: string; detail: string; url: string }> = [];
    const teletipo: Array<{ name: string; detail: string; url: string }> = [];

    for (const s of sourcesRes.results ?? []) {
      const entry = {
        name: s.name,
        detail: s.detected_origin ? `Teletipo (${s.detected_origin.replace("wire:", "").toUpperCase()})` : s.title.slice(0, 80),
        url: s.url,
      };
      if (s.kind === "oficial" || s.kind === "social_oficial") oficiales.push(entry);
      else if (s.detected_origin) teletipo.push(entry);
      else propia.push(entry);
    }

    const relatedRes = await db
      .prepare(
        `SELECT e2.headline
         FROM event_relations r
         JOIN events e2 ON e2.id = r.related_event_id
         WHERE r.event_id = ?
         LIMIT 4`
      )
      .bind(ev.id)
      .all<{ headline: string }>();

    let body: string[] = [];
    try {
      const parsedBody = JSON.parse(ev.body_json);
      if (Array.isArray(parsedBody) && parsedBody.length > 0) {
        body = parsedBody.map(String);
      }
    } catch {
      body = [ev.summary];
    }

    storiesById[ev.id] = {
      id: ev.id,
      section: SECTION_LABELS[ev.section] || "Nacional",
      headline: ev.headline,
      summary: ev.summary,
      meta: buildStoryMetaLine(ev),
      whyHere: ev.why_here || undefined,
      image: ev.image_url,
      imageAlt: ev.headline,
      caption: ev.image_caption || undefined,
      credit: ev.image_credit || undefined,
      creditUrl: ev.image_credit_url || undefined,
      publishedAt: formatTimeMadrid(ev.published_at),
      updatedAt: formatTimeMadrid(ev.updated_at),
      updatedAtIso: ev.last_substantial_update_at,
      sourcesCount: Math.max(1, ev.sources_count),
      independentOrigins: Math.max(1, ev.independent_origins),
      storyUpdateSinceVisit: timeline[0]?.text,
      body,
      correction: correctionNote,
      claims: groupedClaims,
      timeline,
      sources: { oficiales, propia, teletipo },
      related: (relatedRes.results ?? []).map((r) => r.headline),
    };
  }

  // Separate Avisos (never duplicated in Destacadas, §4.1)
  const alertEvents = events.filter((e) => e.is_alert === 1).slice(0, 3);
  const alertIds = new Set(alertEvents.map((e) => e.id));

  const alerts: EditionAlertView[] = alertEvents.map((e) => ({
    storyId: e.id,
    title: e.headline,
    shortTitle: (e.alert_short_title || e.headline).slice(0, 90),
    shortSource: e.alert_source_label || "Fuente oficial",
    meta: `Actualizado ${formatTimeMadrid(e.updated_at)}`,
  }));

  const regularEvents = events.filter((e) => !alertIds.has(e.id));
  const qualified = regularEvents.filter(
    (e) => e.importance_score >= IMPORTANCE_WEIGHTS.frontPageThreshold
  );
  const frontPool = (qualified.length > 0 ? qualified : regularEvents).slice(0, 20);

  // Destacadas: between 3 and 7 (or fewer if fewer exist — never padded!)
  const featuredCount = Math.min(5, frontPool.length);
  const featured: EditionStoryView[] = frontPool.slice(0, featuredCount).map((ev, idx) => ({
    ...storiesById[ev.id]!,
    isLead: idx === 0,
  }));

  // También hoy: next up to 15 compact stories
  const compact: EditionCompactView[] = frontPool.slice(featuredCount, featuredCount + 15).map((ev) => ({
    id: ev.id,
    section: SECTION_LABELS[ev.section] || "Nacional",
    headline: ev.headline,
    meta: buildStoryMetaLine(ev),
  }));

  // Recent substantial changes sorted newest-first for client-side localStorage filtering
  const recentChanges = featured
    .slice(0, 4)
    .map((story) => ({
      storyId: story.id,
      text: story.storyUpdateSinceVisit || `${story.section}: ${story.headline}`,
      occurredAtIso: story.updatedAtIso,
    }));

  const fallbackLongGapSummary = featured
    .slice(0, 3)
    .map((s) => s.headline)
    .join(". ") + ".";

  const activeSourcesRow = await db
    .prepare("SELECT COUNT(*) AS cnt FROM sources WHERE enabled = 1")
    .first<{ cnt: number }>();

  return {
    editionId: `ed-${nowIso.slice(0, 16).replace(/[:T]/g, "-")}`,
    publishedAtIso: nowIso,
    editionTime: formatTimeMadrid(nowIso),
    editionDate: formatDateMadrid(nowIso),
    totalSources: activeSourcesRow?.cnt ?? SOURCE_CATALOG.length,
    isDemoData: false,
    sinceLastVisit: {
      recentLabel: `Edición ${formatTimeMadrid(nowIso)}`,
      recentChanges,
      longGapLabel: "Últimos 3 días",
      longGapSummary: longGapSummaryOverride || fallbackLongGapSummary,
    },
    alerts,
    featured,
    compact,
    storiesById,
  };
}

export async function getActiveLiveEvents(
  db: D1Database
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

export async function expireStaleLiveEvents(db: D1Database): Promise<number> {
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

export async function publishEditionSnapshot(
  env: Env,
  snapshot: EditionSnapshot
): Promise<void> {
  const json = JSON.stringify(snapshot);
  const r2Key = `editions/${snapshot.editionId}.json`;

  await Promise.all([
    env.RAW_DOCS.put(r2Key, json, {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    }),
    env.EDITION_KV.put("edition:latest", json),
    env.DB.prepare(
      `INSERT INTO editions (id, published_at, snapshot_r2_key, stories_count, sources_count, long_gap_summary)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(
        snapshot.editionId,
        snapshot.publishedAtIso,
        r2Key,
        snapshot.featured.length + snapshot.compact.length,
        snapshot.totalSources,
        snapshot.sinceLastVisit.longGapSummary
      )
      .run(),
  ]);
}

export async function getLatestEditionSnapshot(env: Env): Promise<EditionSnapshot | null> {
  const cached = await env.EDITION_KV.get("edition:latest", "json");
  if (cached) {
    return cached as EditionSnapshot;
  }
  return null;
}

export async function getStoryFromLatestEdition(
  env: Env,
  storyId: string
): Promise<EditionStoryView | null> {
  const edition = await getLatestEditionSnapshot(env);
  if (!edition) return null;
  return (
    edition.featured.find((s) => s.id === storyId) ??
    edition.storiesById?.[storyId] ??
    null
  );
}

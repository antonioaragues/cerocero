import type {
  ClaimState,
  EditionAlertView,
  EditionClaimView,
  EditionCompactView,
  EditionDayItem,
  EditionSnapshot,
  EditionStoryView,
  EvidenceLevel,
  SectionLabel,
  SectionSlug,
} from "../types.ts";
import type { Database } from "../ports/database.ts";
import { isWireOrigin, originLabel } from "../sources/aggregators.ts";
import { SOURCE_CATALOG } from "../sources/catalog.ts";
import { parseEventSignals } from "../db/repository.ts";
import { rankEditionEvents, type RankableEvent, type RankedEvent } from "./ranking.ts";
import {
  buildStoryMetaLine,
  formatDateMadrid,
  formatStampMadrid,
  formatTimeMadrid,
  SECTION_LABELS,
} from "./format.ts";

/**
 * Builds the precomputed EditionSnapshot strictly from D1 records (§4.1, §4.2, §7.8).
 * Only events with Spanish copy drafted by the newsroom step are eligible, so readers never
 * see a raw headline or an untranslated source summary.
 */

interface EventRow {
  id: string;
  section: SectionSlug;
  headline: string;
  summary: string;
  body_json: string;
  why_here: string | null;
  alert_short_title: string | null;
  alert_source_label: string | null;
  signals_json: string | null;
  live_mode: number;
  live_mode_until: string | null;
  image_url: string | null;
  image_caption: string | null;
  image_credit: string | null;
  image_credit_url: string | null;
  sources_count: number;
  independent_origins: number;
  open_questions_count: number;
  disputed_count: number;
  confirmed_count: number;
  published_at: string;
  updated_at: string;
  last_substantial_update_at: string;
}

/** Events older than this (without substantial updates) are left out of every list. */
const SNAPSHOT_WINDOW_HOURS = 72;

function isLiveNow(row: EventRow, nowMs: number): boolean {
  if (row.live_mode !== 1) return false;
  if (!row.live_mode_until) return true;
  const until = Date.parse(row.live_mode_until);
  return Number.isNaN(until) || until > nowMs;
}

async function buildStoryView(
  db: Database,
  ev: EventRow,
  nowIso: string,
  live: boolean
): Promise<EditionStoryView> {
  const [claimsRes, timelineRes, sourcesRes, relatedRes] = await Promise.all([
    db
      .prepare(
        `SELECT c.id, c.text, c.state, c.correction_note,
                e.literal_quote, e.level, s.name AS source_name, d.url AS doc_url
         FROM claims c
         LEFT JOIN evidence e ON e.claim_id = c.id AND e.verified_literal = 1
         LEFT JOIN sources s ON s.id = e.source_id
         LEFT JOIN documents d ON d.id = e.document_id
         WHERE c.event_id = ?
         ORDER BY c.created_at ASC, e.level ASC`
      )
      .bind(ev.id)
      .all<{
        id: string;
        text: string;
        state: ClaimState;
        correction_note: string | null;
        literal_quote: string | null;
        level: EvidenceLevel | null;
        source_name: string | null;
        doc_url: string | null;
      }>(),
    db
      .prepare(
        `SELECT occurred_at, kind, summary, proof_label, proof_url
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
        proof_url: string | null;
      }>(),
    db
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
      }>(),
    db
      .prepare(
        `SELECT e2.id, e2.headline
         FROM event_relations r
         JOIN events e2 ON e2.id = r.related_event_id
         WHERE r.event_id = ? AND e2.drafted_at IS NOT NULL
         LIMIT 4`
      )
      .bind(ev.id)
      .all<{ id: string; headline: string }>(),
  ]);

  // Group rows by claim so several proofs never duplicate a claim card
  const seenClaims = new Map<
    string,
    {
      text: string;
      state: ClaimState;
      correctionNote: string | null;
      sources: string[];
      proofUrl: string;
      quote?: string;
      level: EvidenceLevel | null;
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

  const claims = {
    confirmado: [] as EditionClaimView[],
    segun: [] as EditionClaimView[],
    enDisputa: [] as EditionClaimView[],
    abierto: [] as EditionClaimView[],
  };
  let correction: { time: string; text: string } | undefined;

  for (const item of seenClaims.values()) {
    const view: EditionClaimView = {
      text: item.text,
      proofLabel:
        item.sources.length > 0
          ? `${item.sources.join(" · ")}${item.level === "A" ? " (nivel A)" : ""}`
          : "Sin fuente concluyente",
      proofUrl: item.proofUrl,
      quote: item.quote,
    };
    if (item.state === "confirmada") claims.confirmado.push(view);
    else if (item.state === "atribuida") claims.segun.push(view);
    else if (item.state === "en_disputa" || item.state === "desmentida") claims.enDisputa.push(view);
    else if (item.state === "abierta") claims.abierto.push(view);
    else if (item.state === "corregida" && item.correctionNote) {
      correction = { time: formatStampMadrid(ev.updated_at, nowIso), text: item.correctionNote };
    }
  }

  const timeline = (timelineRes.results ?? []).map((t) => ({
    time: formatStampMadrid(t.occurred_at, nowIso),
    text: t.summary,
    proof: t.proof_label || "Fuente verificada",
    proofUrl: t.proof_url || undefined,
    isCorrection: t.kind === "correccion",
  }));

  const oficiales: Array<{ name: string; detail: string; url: string }> = [];
  const propia: Array<{ name: string; detail: string; url: string }> = [];
  const teletipo: Array<{ name: string; detail: string; url: string }> = [];
  const reproducciones: Array<{ name: string; detail: string; url: string }> = [];
  for (const s of sourcesRes.results ?? []) {
    const isWire = isWireOrigin(s.detected_origin);
    const entry = {
      name: s.name,
      detail: !s.detected_origin
        ? s.title.slice(0, 90)
        : isWire
          ? `Teletipo (${s.detected_origin.replace("wire:", "").toUpperCase()})`
          : `Enlaza a ${originLabel(s.detected_origin)}`,
      url: s.url,
    };
    if (s.kind === "oficial" || s.kind === "social_oficial") oficiales.push(entry);
    else if (isWire) teletipo.push(entry);
    else if (s.detected_origin) reproducciones.push(entry);
    else propia.push(entry);
  }

  let body: string[] = [];
  try {
    const parsed = JSON.parse(ev.body_json);
    if (Array.isArray(parsed)) body = parsed.map(String).filter(Boolean);
  } catch {
    // fall through to summary
  }
  if (body.length === 0) body = [ev.summary];

  return {
    id: ev.id,
    section: SECTION_LABELS[ev.section] ?? "Nacional",
    isLive: live,
    headline: ev.headline,
    summary: ev.summary,
    meta: buildStoryMetaLine(ev),
    whyHere: ev.why_here || undefined,
    image: ev.image_url,
    imageAlt: ev.image_caption || ev.headline,
    caption: ev.image_caption || undefined,
    credit: ev.image_credit || undefined,
    creditUrl: ev.image_credit_url || undefined,
    publishedAt: formatStampMadrid(ev.published_at, nowIso),
    publishedAtIso: ev.published_at,
    updatedAt: formatStampMadrid(ev.last_substantial_update_at, nowIso),
    updatedAtIso: ev.last_substantial_update_at,
    sourcesCount: Math.max(1, ev.sources_count),
    independentOrigins: Math.max(1, ev.independent_origins),
    storyUpdateSinceVisit: timeline[0]?.text,
    body,
    correction,
    claims,
    timeline,
    sources: { oficiales, propia, teletipo, ...(reproducciones.length ? { reproducciones } : {}) },
    related: relatedRes.results ?? [],
  };
}

export async function buildEditionSnapshotFromD1(
  db: Database,
  options: { longGapSummary?: string; nowMs?: number } = {}
): Promise<EditionSnapshot | null> {
  const nowMs = options.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cutoffIso = new Date(nowMs - SNAPSHOT_WINDOW_HOURS * 60 * 60 * 1000).toISOString();

  const eventsRes = await db
    .prepare(
      `SELECT e.id, e.section, e.headline, e.summary, e.body_json, e.why_here,
              e.alert_short_title, e.alert_source_label, e.signals_json,
              e.live_mode, e.live_mode_until,
              e.image_url, e.image_caption, e.image_credit, e.image_credit_url,
              e.sources_count, e.independent_origins, e.open_questions_count, e.disputed_count,
              e.published_at, e.updated_at, e.last_substantial_update_at,
              (SELECT COUNT(*) FROM claims c WHERE c.event_id = e.id AND c.state = 'confirmada') AS confirmed_count
       FROM events e
       WHERE e.status = 'activo' AND e.drafted_at IS NOT NULL AND e.last_substantial_update_at >= ?
       ORDER BY e.importance_score DESC, e.last_substantial_update_at DESC
       LIMIT 80`
    )
    .bind(cutoffIso)
    .all<EventRow>();

  const rows = eventsRes.results ?? [];
  if (rows.length === 0) return null;

  const rowsById = new Map(rows.map((r) => [r.id, r]));
  const rankable: RankableEvent[] = rows.map((r) => ({
    id: r.id,
    section: r.section,
    signals: parseEventSignals(r.signals_json),
    independentOrigins: r.independent_origins,
    confirmedCount: r.confirmed_count,
    lastSubstantialUpdateAt: r.last_substantial_update_at,
    liveMode: isLiveNow(r, nowMs),
    headline: r.headline,
  }));

  const ranked = rankEditionEvents(rankable, nowMs);
  if (ranked.featured.length === 0 && ranked.compact.length === 0 && ranked.alerts.length === 0) {
    return null;
  }

  const neededIds = new Set<string>();
  const collect = (list: RankedEvent[]) => list.forEach((e) => neededIds.add(e.id));
  collect(ranked.alerts);
  collect(ranked.featured);
  collect(ranked.compact);
  Object.values(ranked.sections).forEach(collect);
  collect(ranked.day);

  const storiesById: Record<string, EditionStoryView> = {};
  for (const id of neededIds) {
    const row = rowsById.get(id);
    if (!row) continue;
    storiesById[id] = await buildStoryView(db, row, nowIso, isLiveNow(row, nowMs));
  }

  const alerts: EditionAlertView[] = ranked.alerts.map((e) => {
    const row = rowsById.get(e.id)!;
    return {
      storyId: e.id,
      title: row.headline,
      shortTitle: (row.alert_short_title || row.headline).slice(0, 110),
      shortSource: row.alert_source_label || "Fuente oficial",
      meta: `Actualizado ${formatStampMadrid(row.last_substantial_update_at, nowIso)}`,
    };
  });

  const featured: EditionStoryView[] = ranked.featured.map((e, idx) => ({
    ...storiesById[e.id]!,
    isLead: idx === 0,
  }));

  const compact: EditionCompactView[] = ranked.compact.map((e) => {
    const story = storiesById[e.id]!;
    return {
      id: e.id,
      section: story.section,
      headline: story.headline,
      meta: story.meta,
      isLive: story.isLive,
    };
  });

  const day: EditionDayItem[] = ranked.day
    .map((e) => storiesById[e.id])
    .filter((story): story is EditionStoryView => Boolean(story))
    .map((story) => ({
      id: story.id,
      section: story.section,
      headline: story.headline,
      summary: story.summary,
      meta: story.meta,
      updatedAt: story.updatedAt,
      updatedAtIso: story.updatedAtIso ?? "",
      isLive: story.isLive,
    }));

  const sections: Partial<Record<SectionLabel, string[]>> = {};
  for (const [slug, list] of Object.entries(ranked.sections) as Array<[SectionSlug, RankedEvent[]]>) {
    sections[SECTION_LABELS[slug]] = list.map((e) => e.id);
  }

  // Newest substantial changes across the whole front page; the client keeps only those newer
  // than the reader's previous visit (§4.1 «Desde tu última visita»).
  const recentChanges = [...ranked.alerts, ...ranked.featured, ...ranked.compact]
    .map((e) => storiesById[e.id]!)
    .filter((story) => Boolean(story.storyUpdateSinceVisit))
    .sort((a, b) => Date.parse(b.updatedAtIso ?? "") - Date.parse(a.updatedAtIso ?? ""))
    .slice(0, 8)
    .map((story) => ({
      storyId: story.id,
      headline: story.headline,
      text: story.storyUpdateSinceVisit!,
      occurredAtIso: story.updatedAtIso,
    }));

  const fallbackLongGapSummary = featured
    .slice(0, 3)
    .map((s) => s.headline.replace(/[.\s]+$/, ""))
    .join(". ")
    .concat(".");

  const activeSourcesRow = await db
    .prepare("SELECT COUNT(*) AS cnt FROM sources WHERE enabled = 1")
    .first<{ cnt: number }>();

  return {
    editionId: `ed-${nowIso.slice(0, 16).replace(/[:T]/g, "-")}`,
    publishedAtIso: nowIso,
    editionTime: formatTimeMadrid(nowIso),
    editionDate: formatDateMadrid(nowIso),
    totalSources: activeSourcesRow?.cnt || SOURCE_CATALOG.length,
    isDemoData: false,
    sinceLastVisit: {
      recentLabel: `Edición ${formatTimeMadrid(nowIso)}`,
      recentChanges,
      longGapLabel: "Últimos días",
      longGapSummary: options.longGapSummary || fallbackLongGapSummary,
    },
    alerts,
    featured,
    compact,
    sections,
    day,
    storiesById,
  };
}

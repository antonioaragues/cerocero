-- Portada de noticias — Secciones Tecnología, Ciencia y Cultura (§4.1)
--
-- The section CHECK constraints of `sources` and `events` cannot be altered in SQLite. Dropping a
-- parent table runs an implicit DELETE that would CASCADE through claims, evidence and the
-- timeline, so the whole related family is rebuilt instead:
--   1. create *_new tables that reference each other,
--   2. copy every row,
--   3. drop the old tables children-first (no cascade reaches the new ones),
--   4. rename *_new back (SQLite rewrites the references between them).
-- Section values are no longer constrained in SQL: the application validates them (SECTION_SLUGS),
-- so adding a section never needs this rebuild again.

PRAGMA defer_foreign_keys = true;

CREATE TABLE sources_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('oficial', 'agencia', 'medio', 'social_oficial')),
  default_level TEXT NOT NULL CHECK (default_level IN ('A', 'B', 'C', 'D')),
  section_hint TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'es',
  feed_url TEXT NOT NULL,
  site_url TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'standard' CHECK (tier IN ('radar', 'standard')),
  is_paywalled INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  etag TEXT,
  last_modified TEXT,
  last_fetched_at TEXT,
  last_error TEXT,
  last_success_at TEXT
);
INSERT INTO sources_new
  (id, name, kind, default_level, section_hint, language, feed_url, site_url, tier, is_paywalled,
   enabled, etag, last_modified, last_fetched_at, last_error, last_success_at)
SELECT id, name, kind, default_level, section_hint, language, feed_url, site_url, tier, is_paywalled,
       enabled, etag, last_modified, last_fetched_at, last_error, last_success_at
FROM sources;

CREATE TABLE documents_new (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources_new(id),
  url TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT,
  language TEXT NOT NULL DEFAULT 'es',
  published_at TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  r2_key TEXT,
  detected_origin TEXT,
  image_url TEXT,
  image_caption TEXT,
  processed INTEGER NOT NULL DEFAULT 0
);
INSERT INTO documents_new
  (id, source_id, url, title, summary, language, published_at, fetched_at, r2_key, detected_origin,
   image_url, image_caption, processed)
SELECT id, source_id, url, title, summary, language, published_at, fetched_at, r2_key, detected_origin,
       image_url, image_caption, processed
FROM documents;

CREATE TABLE events_new (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  section TEXT NOT NULL,
  headline TEXT NOT NULL,
  summary TEXT NOT NULL,
  body_json TEXT NOT NULL DEFAULT '[]',
  why_here TEXT,
  status TEXT NOT NULL DEFAULT 'activo' CHECK (status IN ('activo', 'cerrado')),
  is_alert INTEGER NOT NULL DEFAULT 0,
  alert_short_title TEXT,
  alert_source_label TEXT,
  live_mode INTEGER NOT NULL DEFAULT 0,
  live_mode_until TEXT,
  importance_score REAL NOT NULL DEFAULT 0,
  signals_json TEXT,
  image_url TEXT,
  image_caption TEXT,
  image_credit TEXT,
  image_credit_url TEXT,
  sources_count INTEGER NOT NULL DEFAULT 0,
  independent_origins INTEGER NOT NULL DEFAULT 0,
  open_questions_count INTEGER NOT NULL DEFAULT 0,
  disputed_count INTEGER NOT NULL DEFAULT 0,
  published_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_substantial_update_at TEXT NOT NULL,
  drafted_at TEXT
);
INSERT INTO events_new
  (id, slug, section, headline, summary, body_json, why_here, status, is_alert, alert_short_title,
   alert_source_label, live_mode, live_mode_until, importance_score, signals_json, image_url,
   image_caption, image_credit, image_credit_url, sources_count, independent_origins,
   open_questions_count, disputed_count, published_at, updated_at, last_substantial_update_at, drafted_at)
SELECT id, slug, section, headline, summary, body_json, why_here, status, is_alert, alert_short_title,
       alert_source_label, live_mode, live_mode_until, importance_score, signals_json, image_url,
       image_caption, image_credit, image_credit_url, sources_count, independent_origins,
       open_questions_count, disputed_count, published_at, updated_at, last_substantial_update_at, drafted_at
FROM events;

CREATE TABLE event_relations_new (
  event_id TEXT NOT NULL REFERENCES events_new(id) ON DELETE CASCADE,
  related_event_id TEXT NOT NULL REFERENCES events_new(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL CHECK (relation_type IN ('relacionado', 'division', 'fusion')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (event_id, related_event_id, relation_type)
);
INSERT INTO event_relations_new (event_id, related_event_id, relation_type, created_at)
SELECT event_id, related_event_id, relation_type, created_at FROM event_relations;

CREATE TABLE claims_new (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events_new(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('hecho', 'declaracion')),
  speaker TEXT,
  state TEXT NOT NULL CHECK (state IN ('confirmada', 'atribuida', 'en_disputa', 'abierta', 'desmentida', 'corregida')),
  correction_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO claims_new (id, event_id, text, kind, speaker, state, correction_note, created_at, updated_at)
SELECT id, event_id, text, kind, speaker, state, correction_note, created_at, updated_at FROM claims;

CREATE TABLE claim_history_new (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims_new(id) ON DELETE CASCADE,
  previous_state TEXT,
  next_state TEXT NOT NULL,
  reason TEXT,
  changed_at TEXT NOT NULL
);
INSERT INTO claim_history_new (id, claim_id, previous_state, next_state, reason, changed_at)
SELECT id, claim_id, previous_state, next_state, reason, changed_at FROM claim_history;

CREATE TABLE evidence_new (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims_new(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES documents_new(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES sources_new(id),
  literal_quote TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('A', 'B', 'C', 'D')),
  stance TEXT NOT NULL CHECK (stance IN ('apoya', 'contradice')),
  is_competent INTEGER NOT NULL DEFAULT 0,
  origin_key TEXT NOT NULL,
  verified_literal INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
INSERT INTO evidence_new
  (id, claim_id, document_id, source_id, literal_quote, level, stance, is_competent, origin_key,
   verified_literal, created_at)
SELECT id, claim_id, document_id, source_id, literal_quote, level, stance, is_competent, origin_key,
       verified_literal, created_at
FROM evidence;

CREATE TABLE timeline_events_new (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events_new(id) ON DELETE CASCADE,
  occurred_at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('novedad', 'cambio_estado', 'correccion', 'division', 'fusion')),
  summary TEXT NOT NULL,
  proof_label TEXT,
  proof_url TEXT,
  evidence_id TEXT REFERENCES evidence_new(id) ON DELETE SET NULL
);
INSERT INTO timeline_events_new (id, event_id, occurred_at, kind, summary, proof_label, proof_url, evidence_id)
SELECT id, event_id, occurred_at, kind, summary, proof_label, proof_url, evidence_id FROM timeline_events;

-- Children first, so no implicit DELETE cascades into rows that still matter
DROP TABLE timeline_events;
DROP TABLE evidence;
DROP TABLE claim_history;
DROP TABLE claims;
DROP TABLE event_relations;
DROP TABLE events;
DROP TABLE documents;
DROP TABLE sources;

ALTER TABLE sources_new RENAME TO sources;
ALTER TABLE documents_new RENAME TO documents;
ALTER TABLE events_new RENAME TO events;
ALTER TABLE event_relations_new RENAME TO event_relations;
ALTER TABLE claims_new RENAME TO claims;
ALTER TABLE claim_history_new RENAME TO claim_history;
ALTER TABLE evidence_new RENAME TO evidence;
ALTER TABLE timeline_events_new RENAME TO timeline_events;

CREATE INDEX IF NOT EXISTS idx_documents_source_fetched ON documents(source_id, fetched_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_unprocessed ON documents(processed, fetched_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_unprocessed_published ON documents(processed, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_active_score ON events(status, importance_score DESC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_live ON events(live_mode, live_mode_until);
CREATE INDEX IF NOT EXISTS idx_events_drafted ON events(status, drafted_at);
CREATE INDEX IF NOT EXISTS idx_claims_event ON claims(event_id, state);
CREATE INDEX IF NOT EXISTS idx_evidence_claim ON evidence(claim_id);
CREATE INDEX IF NOT EXISTS idx_timeline_event ON timeline_events(event_id, occurred_at DESC);

-- Portada de noticias — Esquema inicial D1 (SQLite)
-- Referencia: ESPECIFICACIONES.md §5

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('oficial', 'agencia', 'medio', 'social_oficial')),
  default_level TEXT NOT NULL CHECK (default_level IN ('A', 'B', 'C', 'D')),
  section_hint TEXT NOT NULL CHECK (section_hint IN ('nacional', 'internacional', 'economia')),
  language TEXT NOT NULL DEFAULT 'es',
  feed_url TEXT NOT NULL,
  site_url TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'standard' CHECK (tier IN ('radar', 'standard')),
  is_paywalled INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  etag TEXT,
  last_modified TEXT,
  last_fetched_at TEXT
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources(id),
  url TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT,
  language TEXT NOT NULL DEFAULT 'es',
  published_at TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  r2_key TEXT,
  detected_origin TEXT, -- e.g. 'wire:efe', 'wire:europa-press', 'wire:afp', NULL = original
  image_url TEXT,
  image_caption TEXT,
  processed INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_documents_source_fetched ON documents(source_id, fetched_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_unprocessed ON documents(processed, fetched_at DESC);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  section TEXT NOT NULL CHECK (section IN ('nacional', 'internacional', 'economia')),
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
  last_substantial_update_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_active_score ON events(status, importance_score DESC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_live ON events(live_mode, live_mode_until);

CREATE TABLE IF NOT EXISTS event_relations (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  related_event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL CHECK (relation_type IN ('relacionado', 'division', 'fusion')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (event_id, related_event_id, relation_type)
);

CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('hecho', 'declaracion')),
  speaker TEXT,
  state TEXT NOT NULL CHECK (state IN ('confirmada', 'atribuida', 'en_disputa', 'abierta', 'desmentida', 'corregida')),
  correction_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_claims_event ON claims(event_id, state);

CREATE TABLE IF NOT EXISTS claim_history (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  previous_state TEXT,
  next_state TEXT NOT NULL,
  reason TEXT,
  changed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES sources(id),
  literal_quote TEXT NOT NULL, -- stored verbatim in original document language (§1.3 & §3.2)
  level TEXT NOT NULL CHECK (level IN ('A', 'B', 'C', 'D')),
  stance TEXT NOT NULL CHECK (stance IN ('apoya', 'contradice')),
  is_competent INTEGER NOT NULL DEFAULT 0,
  origin_key TEXT NOT NULL, -- used for deterministic independence checks (§3.1)
  verified_literal INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_evidence_claim ON evidence(claim_id);

CREATE TABLE IF NOT EXISTS timeline_events (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  occurred_at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('novedad', 'cambio_estado', 'correccion', 'division', 'fusion')),
  summary TEXT NOT NULL,
  proof_label TEXT,
  proof_url TEXT,
  evidence_id TEXT REFERENCES evidence(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_timeline_event ON timeline_events(event_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS editions (
  id TEXT PRIMARY KEY,
  published_at TEXT NOT NULL,
  snapshot_r2_key TEXT NOT NULL,
  stories_count INTEGER NOT NULL DEFAULT 0,
  sources_count INTEGER NOT NULL DEFAULT 0,
  long_gap_summary TEXT
);

CREATE INDEX IF NOT EXISTS idx_editions_published ON editions(published_at DESC);

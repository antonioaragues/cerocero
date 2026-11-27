-- Portada de noticias — Redacción garantizada y salud de fuentes
-- Referencia: ESPECIFICACIONES.md §4 (todo el contenido en español) y §7 (operación)

-- Only events whose copy has been drafted in Spanish reach the front page.
ALTER TABLE events ADD COLUMN drafted_at TEXT;
UPDATE events SET drafted_at = updated_at WHERE why_here IS NOT NULL;

-- Per-source fetch health, exposed in /api/health for operations.
ALTER TABLE sources ADD COLUMN last_error TEXT;
ALTER TABLE sources ADD COLUMN last_success_at TEXT;

CREATE INDEX IF NOT EXISTS idx_documents_unprocessed_published ON documents(processed, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_drafted ON events(status, drafted_at);

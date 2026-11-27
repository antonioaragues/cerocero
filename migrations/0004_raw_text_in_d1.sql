-- Portada de noticias — Texto original en D1 cuando no hay R2 (§1.3 verificación literal)
-- Se conserva 7 días (pruneOldRawText); las citas verificadas permanecen en `evidence`.
ALTER TABLE documents ADD COLUMN raw_text TEXT;

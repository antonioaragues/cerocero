-- cerocero — Registro de cada llamada a un LLM (proveedor, modelo, tokens, coste, latencia, resultado)
-- para comparar proveedores con datos. Se conserva 90 días (pruneOldLlmCalls).
CREATE TABLE IF NOT EXISTS llm_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  task TEXT NOT NULL,
  schema_name TEXT,
  provider TEXT NOT NULL,
  model TEXT,
  ok INTEGER NOT NULL,
  error TEXT,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  cost_usd REAL,
  latency_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_llm_calls_created ON llm_calls (created_at);

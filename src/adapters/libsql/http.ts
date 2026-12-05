import type { Database, QueryResult, RunResult, Statement } from "../../ports/database.ts";

/**
 * libSQL / Turso behind the Database port, over its HTTP API (Hrana v2 «pipeline»), with fetch
 * only: it works on Node and on Workers, and lets a runtime without a persistent disk (Cloud Run,
 * serverless containers) keep the same SQLite dialect and migrations.
 *
 *   https://docs.turso.tech/sdk/http/reference
 */
export interface LibsqlOptions {
  /** libsql://<db>.turso.io, https://… or http://localhost:8080 (sqld) */
  url: string;
  authToken?: string;
}

type HranaValue =
  | { type: "null" }
  | { type: "integer"; value: string }
  | { type: "float"; value: number }
  | { type: "text"; value: string }
  | { type: "blob"; base64: string };

interface HranaStmt {
  sql: string;
  args?: HranaValue[];
}

interface HranaExecuteResult {
  cols: Array<{ name: string | null }>;
  rows: HranaValue[][];
  affected_row_count: number;
}

type HranaResult =
  | { type: "ok"; response: { type: string; result?: HranaExecuteResult | HranaBatchResult } }
  | { type: "error"; error: { message: string; code?: string } };

interface HranaBatchResult {
  step_results: Array<HranaExecuteResult | null>;
  step_errors: Array<{ message: string } | null>;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

export function encodeValue(value: unknown): HranaValue {
  if (value === null || value === undefined) return { type: "null" };
  if (typeof value === "boolean") return { type: "integer", value: value ? "1" : "0" };
  if (typeof value === "bigint") return { type: "integer", value: value.toString() };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { type: "integer", value: String(value) } : { type: "float", value };
  }
  if (typeof value === "string") return { type: "text", value };
  if (value instanceof Uint8Array) return { type: "blob", base64: toBase64(value) };
  return { type: "text", value: JSON.stringify(value) };
}

export function decodeValue(value: HranaValue): unknown {
  switch (value.type) {
    case "null":
      return null;
    case "integer":
      return Number(value.value);
    case "float":
      return value.value;
    case "text":
      return value.value;
    case "blob": {
      const binary = atob(value.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    }
  }
}

function rowsOf<T>(result: HranaExecuteResult): T[] {
  return result.rows.map((row) => {
    const obj: Record<string, unknown> = {};
    result.cols.forEach((col, i) => {
      obj[col.name ?? String(i)] = decodeValue(row[i]!);
    });
    return obj as T;
  });
}

export interface LibsqlDatabase extends Database {
  /** Runs a multi-statement script (migrations) atomically */
  execScript(sql: string): Promise<void>;
}

export function libsqlDatabase(options: LibsqlOptions): LibsqlDatabase {
  const base = options.url.replace(/^libsql:\/\//, "https://").replace(/\/+$/, "");
  const statements = new WeakMap<Statement, HranaStmt>();

  async function pipeline(requests: unknown[]): Promise<HranaResult[]> {
    const response = await fetch(`${base}/v2/pipeline`, {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: {
        "Content-Type": "application/json",
        ...(options.authToken ? { Authorization: `Bearer ${options.authToken}` } : {}),
      },
      // Without a baton the stream is closed afterwards: an unfinished transaction is rolled back
      body: JSON.stringify({ requests: [...requests, { type: "close" }] }),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`libSQL HTTP ${response.status}: ${errText.slice(0, 300)}`);
    }
    const payload = (await response.json()) as { results: HranaResult[] };
    for (const result of payload.results) {
      if (result.type === "error") throw new Error(`libSQL: ${result.error.message}`);
    }
    return payload.results;
  }

  async function execute(stmt: HranaStmt): Promise<HranaExecuteResult> {
    const [result] = await pipeline([{ type: "execute", stmt }]);
    return (result as Extract<HranaResult, { type: "ok" }>).response.result as HranaExecuteResult;
  }

  const statement = (sql: string, args: HranaValue[] = []): Statement => {
    const stmt: Statement = {
      bind: (...values: unknown[]) => statement(sql, values.map(encodeValue)),
      all: async <T>(): Promise<QueryResult<T>> => ({ results: rowsOf<T>(await execute({ sql, args })) }),
      first: async <T>(): Promise<T | null> => rowsOf<T>(await execute({ sql, args }))[0] ?? null,
      run: async (): Promise<RunResult> => ({ meta: { changes: (await execute({ sql, args })).affected_row_count } }),
    };
    statements.set(stmt, { sql, args });
    return stmt;
  };

  return {
    prepare: (sql) => statement(sql),

    async batch(list) {
      // BEGIN, then each statement only if the previous step succeeded, then COMMIT; ROLLBACK if
      // the commit step did not succeed. One round trip, atomic.
      const stmts = list.map((s) => {
        const known = statements.get(s);
        if (!known) throw new Error("libSQL: solo se pueden agrupar sentencias creadas con esta base de datos");
        return known;
      });
      const steps: unknown[] = [{ stmt: { sql: "BEGIN" } }];
      stmts.forEach((stmt, i) => steps.push({ stmt, condition: { type: "ok", step: i } }));
      const commitStep = steps.length;
      steps.push({ stmt: { sql: "COMMIT" }, condition: { type: "ok", step: commitStep - 1 } });
      steps.push({ stmt: { sql: "ROLLBACK" }, condition: { type: "not", cond: { type: "ok", step: commitStep } } });

      const [result] = await pipeline([{ type: "batch", batch: { steps } }]);
      const batch = (result as Extract<HranaResult, { type: "ok" }>).response.result as HranaBatchResult;
      const error = batch.step_errors.find((e) => e !== null);
      if (error) throw new Error(`libSQL: ${error.message}`);
      return batch.step_results.slice(1, 1 + stmts.length).map((r) => ({ meta: { changes: r?.affected_row_count ?? 0 } }));
    },

    async execScript(sql) {
      await pipeline([{ type: "sequence", sql: `BEGIN;\n${sql}\nCOMMIT;` }]);
    },
  };
}

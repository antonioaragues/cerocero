/**
 * Port: relational database. A deliberately small, SQLite-flavoured subset of what the core uses
 * (prepared statements with positional `?` parameters, batches). Cloudflare D1 satisfies it as is;
 * a Node adapter over SQLite (or libSQL/Turso) can implement the same shape.
 *
 * Keep queries in the SQL dialect shared by D1 and SQLite.
 */
export interface QueryResult<T> {
  results: T[];
}

export interface RunResult {
  meta: { changes?: number };
}

export interface Statement {
  bind(...values: unknown[]): Statement;
  all<T = Record<string, unknown>>(): Promise<QueryResult<T>>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<RunResult>;
}

export interface Database {
  prepare(sql: string): Statement;
  /** Runs the statements in one transaction, in order */
  batch(statements: Statement[]): Promise<unknown[]>;
}

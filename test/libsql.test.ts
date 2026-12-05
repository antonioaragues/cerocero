import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeValue, encodeValue, libsqlDatabase } from "../src/adapters/libsql/http.ts";

type Captured = { url: string; headers: Record<string, string>; body: { requests: Array<Record<string, any>> } };

/** Stubs the Hrana pipeline endpoint with one response per call. */
function stubPipeline(...responses: unknown[]) {
  const calls: Captured[] = [];
  const queue = [...responses];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(queue.shift()), { status: 200 });
    })
  );
  return calls;
}

const ok = (result: unknown) => ({ type: "ok", response: { type: "execute", result } });
const closeOk = { type: "ok", response: { type: "close" } };

afterEach(() => vi.unstubAllGlobals());

describe("libSQL / Turso over HTTP (Hrana pipeline)", () => {
  it("runs a parameterised query and returns plain rows", async () => {
    const calls = stubPipeline({
      results: [
        ok({
          cols: [{ name: "id" }, { name: "n" }, { name: "score" }, { name: "note" }],
          rows: [[{ type: "text", value: "a" }, { type: "integer", value: "7" }, { type: "float", value: 0.5 }, { type: "null" }]],
          affected_row_count: 0,
        }),
        closeOk,
      ],
    });
    const db = libsqlDatabase({ url: "libsql://cerocero-demo.turso.io", authToken: "token" });
    const rows = await db.prepare("SELECT * FROM t WHERE id = ? AND live = ?").bind("a", true).all();

    expect(rows.results).toEqual([{ id: "a", n: 7, score: 0.5, note: null }]);
    expect(calls[0]?.url).toBe("https://cerocero-demo.turso.io/v2/pipeline");
    expect(calls[0]?.headers.Authorization).toBe("Bearer token");
    expect(calls[0]?.body.requests).toEqual([
      {
        type: "execute",
        stmt: { sql: "SELECT * FROM t WHERE id = ? AND live = ?", args: [{ type: "text", value: "a" }, { type: "integer", value: "1" }] },
      },
      { type: "close" },
    ]);
  });

  it("reports affected rows and raises server errors", async () => {
    stubPipeline(
      { results: [ok({ cols: [], rows: [], affected_row_count: 3 }), closeOk] },
      { results: [{ type: "error", error: { message: "no such table: nada" } }, closeOk] }
    );
    const db = libsqlDatabase({ url: "http://localhost:8080" });
    expect((await db.prepare("UPDATE t SET x = 1").run()).meta.changes).toBe(3);
    await expect(db.prepare("SELECT * FROM nada").first()).rejects.toThrow(/no such table/);
  });

  it("sends a batch as one atomic request: BEGIN, conditional steps, COMMIT, ROLLBACK on failure", async () => {
    const calls = stubPipeline({
      results: [
        {
          type: "ok",
          response: {
            type: "batch",
            result: {
              step_results: [null, { cols: [], rows: [], affected_row_count: 1 }, { cols: [], rows: [], affected_row_count: 2 }, null, null],
              step_errors: [null, null, null, null, null],
            },
          },
        },
        closeOk,
      ],
    });
    const db = libsqlDatabase({ url: "https://x.turso.io" });
    const results = await db.batch([db.prepare("INSERT INTO a VALUES (?)").bind(1), db.prepare("DELETE FROM b")]);
    expect(results).toEqual([{ meta: { changes: 1 } }, { meta: { changes: 2 } }]);
    const steps = calls[0]?.body.requests[0]?.batch.steps;
    expect(steps.map((s: { stmt: { sql: string } }) => s.stmt.sql)).toEqual(["BEGIN", "INSERT INTO a VALUES (?)", "DELETE FROM b", "COMMIT", "ROLLBACK"]);
    expect(steps[1].condition).toEqual({ type: "ok", step: 0 });
    expect(steps[3].condition).toEqual({ type: "ok", step: 2 });
    expect(steps[4].condition).toEqual({ type: "not", cond: { type: "ok", step: 3 } });
  });

  it("fails the batch when any step failed", async () => {
    stubPipeline({
      results: [
        {
          type: "ok",
          response: { type: "batch", result: { step_results: [null, null, null, null], step_errors: [null, { message: "UNIQUE constraint failed" }, null, null] } },
        },
        closeOk,
      ],
    });
    const db = libsqlDatabase({ url: "https://x.turso.io" });
    await expect(db.batch([db.prepare("INSERT INTO a VALUES (1)")])).rejects.toThrow(/UNIQUE/);
  });

  it("runs migration scripts as one transaction", async () => {
    const calls = stubPipeline({ results: [{ type: "ok", response: { type: "sequence" } }, closeOk] });
    await libsqlDatabase({ url: "https://x.turso.io" }).execScript("CREATE TABLE a (x);\nCREATE TABLE b (y);");
    expect(calls[0]?.body.requests[0]).toEqual({ type: "sequence", sql: "BEGIN;\nCREATE TABLE a (x);\nCREATE TABLE b (y);\nCOMMIT;" });
  });

  it("encodes and decodes every value type", () => {
    expect(encodeValue(undefined)).toEqual({ type: "null" });
    expect(encodeValue(12)).toEqual({ type: "integer", value: "12" });
    expect(encodeValue(1.25)).toEqual({ type: "float", value: 1.25 });
    expect(encodeValue(new Uint8Array([1, 2]))).toEqual({ type: "blob", base64: "AQI=" });
    expect(decodeValue({ type: "blob", base64: "AQI=" })).toEqual(new Uint8Array([1, 2]));
    expect(decodeValue({ type: "integer", value: "9007199254740991" })).toBe(9007199254740991);
  });
});

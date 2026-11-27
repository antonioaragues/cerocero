import { describe, expect, it } from "vitest";
import { getDocumentRawText } from "../src/db/repository.ts";
import type { Env } from "../src/types.ts";

function fakeDb(rawText: string | null) {
  return {
    prepare: () => ({
      bind: () => ({ first: async () => ({ raw_text: rawText }) }),
    }),
  } as unknown as D1Database;
}

const doc = { id: "d1", r2_key: "raw/x/d1.txt", title: "Titular", summary: "Resumen" };

describe("getDocumentRawText (§1.3 verbatim source)", () => {
  it("reads the original from R2 when it is bound", async () => {
    const env = {
      DB: fakeDb("texto en D1"),
      RAW_DOCS: { get: async () => ({ text: async () => "texto en R2" }) },
    } as unknown as Env;
    expect(await getDocumentRawText(env, doc)).toBe("texto en R2");
  });

  it("falls back to the copy kept in D1 when there is no R2", async () => {
    const env = { DB: fakeDb("texto en D1") } as unknown as Env;
    expect(await getDocumentRawText(env, { ...doc, r2_key: null })).toBe("texto en D1");
  });

  it("uses title and summary once the original text has been pruned", async () => {
    const env = { DB: fakeDb(null) } as unknown as Env;
    expect(await getDocumentRawText(env, { ...doc, r2_key: null })).toBe("Titular. Resumen");
  });
});

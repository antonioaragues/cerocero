import { describe, expect, it } from "vitest";
import { getDocumentRawText } from "../src/db/repository.ts";
import type { Database } from "../src/ports/database.ts";
import type { BlobStore } from "../src/ports/storage.ts";

function fakeDb(rawText: string | null) {
  return {
    prepare: () => ({
      bind: () => ({ first: async () => ({ raw_text: rawText }) }),
    }),
  } as unknown as Database;
}

const blobs: BlobStore = { get: async () => "texto en el almacén de ficheros", put: async () => {} };
const doc = { id: "d1", blob_key: "raw/x/d1.txt", title: "Titular", summary: "Resumen" };

describe("getDocumentRawText (§1.3 verbatim source)", () => {
  it("reads the original from the blob store when there is one", async () => {
    expect(await getDocumentRawText({ db: fakeDb("texto en la base de datos"), blobs }, doc)).toBe(
      "texto en el almacén de ficheros"
    );
  });

  it("falls back to the copy kept in the database without a blob store", async () => {
    expect(await getDocumentRawText({ db: fakeDb("texto en la base de datos") }, { ...doc, blob_key: null })).toBe(
      "texto en la base de datos"
    );
  });

  it("uses title and summary once the original text has been pruned", async () => {
    expect(await getDocumentRawText({ db: fakeDb(null) }, { ...doc, blob_key: null })).toBe("Titular. Resumen");
  });
});

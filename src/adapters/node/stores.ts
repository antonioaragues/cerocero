import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import type { BlobStore } from "../../ports/storage.ts";

/** Blob store on the local filesystem (or any mounted volume). Keys are relative paths. */
export function fileBlobStore(rootDir: string): BlobStore {
  const root = resolve(rootDir);
  const pathFor = (key: string) => {
    const full = resolve(root, key);
    if (!full.startsWith(root + sep)) throw new Error(`Clave de fichero no válida: ${key}`);
    return full;
  };

  return {
    async get(key) {
      try {
        return await readFile(pathFor(key), "utf8");
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw err;
      }
    },
    async put(key, body) {
      const path = pathFor(key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, body, "utf8");
    },
  };
}

/** Port: key-value store for the read path (published edition and story files). */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { ttlSeconds?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Port: object storage for original texts and the edition archive. Optional. */
export interface BlobStore {
  get(key: string): Promise<string | null>;
  put(
    key: string,
    body: string,
    options?: { contentType?: string; metadata?: Record<string, string> }
  ): Promise<void>;
}

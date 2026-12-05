import type { ParsedFeedItem, SourceConfig } from "../types.ts";
import { parseAggregatorFeed } from "./aggregators.ts";
import { parseFeedXml } from "./rss.ts";

export interface SourceFetchResult {
  source: SourceConfig;
  status: "modified" | "not_modified" | "error";
  etag: string | null;
  lastModified: string | null;
  items: ParsedFeedItem[];
  error?: string;
}

const MAX_FEED_BYTES = 1_500_000;

/**
 * Conditional HTTP feed fetch using ETag / If-Modified-Since (§7 Radar & Standard ingestion).
 * Bounds body size to avoid exhausting Worker memory.
 */
export async function fetchSourceFeed(
  source: SourceConfig,
  previousHeaders?: { etag?: string | null; lastModified?: string | null }
): Promise<SourceFetchResult> {
  const headers: Record<string, string> = {
    "User-Agent": "PortadaNoticiasBot/0.1 (+https://portada.local; personal-prototype)",
    Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5",
  };

  if (previousHeaders?.etag) {
    headers["If-None-Match"] = previousHeaders.etag;
  }
  if (previousHeaders?.lastModified) {
    headers["If-Modified-Since"] = previousHeaders.lastModified;
  }

  try {
    const response = await fetch(source.feedUrl, {
      headers,
      signal: AbortSignal.timeout(15_000),
    });

    if (response.status === 304) {
      return {
        source,
        status: "not_modified",
        etag: response.headers.get("etag") ?? previousHeaders?.etag ?? null,
        lastModified: response.headers.get("last-modified") ?? previousHeaders?.lastModified ?? null,
        items: [],
      };
    }

    if (!response.ok) {
      return {
        source,
        status: "error",
        etag: previousHeaders?.etag ?? null,
        lastModified: previousHeaders?.lastModified ?? null,
        items: [],
        error: `HTTP ${response.status}`,
      };
    }

    // Stream with an explicit byte cap (Workers best practice: never buffer unbounded responses)
    const reader = response.body?.getReader();
    let xml = "";
    if (reader) {
      const decoder = new TextDecoder();
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_FEED_BYTES) {
          await reader.cancel();
          break;
        }
        xml += decoder.decode(value, { stream: true });
      }
      xml += decoder.decode();
    }

    const items = source.aggregator ? parseAggregatorFeed(source.aggregator, xml, 20) : parseFeedXml(xml, 20);
    return {
      source,
      status: "modified",
      etag: response.headers.get("etag"),
      lastModified: response.headers.get("last-modified"),
      items,
    };
  } catch (err) {
    return {
      source,
      status: "error",
      etag: previousHeaders?.etag ?? null,
      lastModified: previousHeaders?.lastModified ?? null,
      items: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

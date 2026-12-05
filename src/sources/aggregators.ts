import type { AggregatorFormat, ParsedFeedItem } from "../types.ts";
import { SOURCE_CATALOG } from "./catalog.ts";
import { decodeHtmlEntities, extractTag, isNonNewsNoise, isOutOfScopeUrl, normalizeIsoDate, stripHtml } from "./rss.ts";

/**
 * Aggregators (Hacker News, Techmeme) do not report: each item points to another outlet's article.
 * The document keeps the original article's URL, and its origin is that outlet, so it is a
 * reproduction (level C) that never counts as independent from the outlet it points to (§3.1).
 * Origins: `source:<outlet>` when the outlet is in the catalog, `via:<host>` otherwise.
 */

const AGGREGATOR_HOSTS = new Set(["news.ycombinator.com", "techmeme.com", "hnrss.org"]);

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Catalog outlets by host, e.g. theverge.com → theverge (aggregators excluded). */
const OUTLET_BY_HOST = new Map<string, string>();
for (const s of SOURCE_CATALOG) {
  if (s.aggregator) continue;
  const host = hostOf(s.siteUrl);
  if (host && !OUTLET_BY_HOST.has(host)) OUTLET_BY_HOST.set(host, s.outlet ?? s.id);
}

/** Display names of catalog outlets, e.g. theverge → The Verge. */
const NAME_BY_OUTLET = new Map<string, string>();
for (const s of SOURCE_CATALOG) {
  const outlet = s.outlet ?? s.id;
  if (!NAME_BY_OUTLET.has(outlet)) NAME_BY_OUTLET.set(outlet, s.name);
}

/** Origin of an article reached through an aggregator; subdomains match their parent outlet. */
export function originForArticleUrl(url: string): string | null {
  const host = hostOf(url);
  if (!host) return null;
  for (let h = host; h.includes("."); h = h.slice(h.indexOf(".") + 1)) {
    const outlet = OUTLET_BY_HOST.get(h);
    if (outlet) return `source:${outlet}`;
  }
  return `via:${host}`;
}

/** Wire signatures (`wire:`) are agency dispatches; everything else is a linked outlet. */
export function isWireOrigin(origin: string | null): boolean {
  return Boolean(origin?.startsWith("wire:"));
}

/** Human label for a reproduction's origin: «The Verge», «bloomberg.com». */
export function originLabel(origin: string): string {
  if (origin.startsWith("source:")) {
    const outlet = origin.slice("source:".length);
    return NAME_BY_OUTLET.get(outlet) ?? outlet;
  }
  return origin.replace(/^via:/, "");
}

function itemBlocks(xml: string): string[] {
  return xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
}

function isArticle(url: string): boolean {
  const host = hostOf(url);
  return Boolean(host) && !AGGREGATOR_HOSTS.has(host!) && !isOutOfScopeUrl(url);
}

/**
 * Hacker News (hnrss.org): the link is the article itself. Only the title is usable: the
 * description holds points and comment counts, and the comments are never a source.
 */
function parseHackerNews(block: string): ParsedFeedItem | null {
  const title = stripHtml(extractTag(block, "title"));
  const url = stripHtml(extractTag(block, "link"));
  // «Ask HN», «Show HN» and other posts without an external article
  if (!title || !url || !isArticle(url) || /^(ask|tell|launch) hn\b/i.test(title)) return null;
  return {
    url,
    title,
    summary: title,
    content: title,
    publishedAt: normalizeIsoDate(stripHtml(extractTag(block, "pubDate"))),
    detectedOrigin: originForArticleUrl(url),
  };
}

/**
 * Techmeme: the link is Techmeme's permalink; the description names the outlet, links to the
 * article and quotes its first lines. Techmeme's own thumbnails are not used.
 */
function parseTechmeme(block: string): ParsedFeedItem | null {
  const description = decodeHtmlEntities(extractTag(block, "description"));
  const hrefs = [...description.matchAll(/href=["']([^"']+)["']/gi)].map((m) => decodeHtmlEntities(m[1]!.trim()));
  const url = hrefs.find((h) => isArticle(h) && new URL(h).pathname.length > 1);
  if (!url) return null;

  // «Headline (Outlet)» → «Headline»; the outlet is known from the link
  const title = stripHtml(extractTag(block, "title")).replace(/\s*\([^()]+\)\s*$/, "");
  // Text after the dash is the outlet's own opening lines
  const text = stripHtml(description);
  const excerpt = text.split(/\s+—\s+/).slice(1).join(" — ").replace(/\s*…\s*$/, "").trim();
  if (!title) return null;
  return {
    url,
    title,
    summary: excerpt || title,
    content: excerpt ? `${title}. ${excerpt}` : title,
    publishedAt: normalizeIsoDate(stripHtml(extractTag(block, "pubDate"))),
    detectedOrigin: originForArticleUrl(url),
  };
}

export function parseAggregatorFeed(format: AggregatorFormat, xml: string, maxItems = 25): ParsedFeedItem[] {
  const parse = format === "hackernews" ? parseHackerNews : parseTechmeme;
  const items: ParsedFeedItem[] = [];
  for (const block of itemBlocks(xml)) {
    if (items.length >= maxItems) break;
    const item = parse(block);
    if (!item || isNonNewsNoise(item.title, item.summary)) continue;
    // Outlets of the catalog come in through their own feed, with their own text and level.
    // Documents are unique by URL, so an aggregator arriving first would take the article over.
    if (item.detectedOrigin?.startsWith("source:")) continue;
    items.push(item);
  }
  return items;
}

import type { ParsedFeedItem } from "../types.ts";

const WIRE_PATTERNS: Array<{ origin: string; pattern: RegExp }> = [
  {
    origin: "wire:efe",
    pattern: /\b(?:agencia\s+efe|según\s+efe|informa\s+efe)\b|\(\s*efe\s*\)|\/\s*efe\b|\befe\s*[-–/]/i,
  },
  {
    origin: "wire:europa-press",
    pattern: /\b(?:europa\s+press|según\s+europa\s+press)\b|\(\s*ep\s*\)|\bep\s*[-–/]/i,
  },
  {
    origin: "wire:afp",
    pattern: /\b(?:agence\s+france[- ]presse|según\s+afp)\b|\(\s*afp\s*\)|\bafp\s*[-–/]/i,
  },
  {
    origin: "wire:reuters",
    pattern: /\b(?:según\s+reuters|informa\s+reuters)\b|\(\s*reuters\s*\)|\breuters\s*[-–/]/i,
  },
  {
    origin: "wire:ap",
    pattern: /\bassociated\s+press\b|\(\s*ap\s*\)|\bap\s*[-–/]/i,
  },
];

export function detectWireOrigin(text: string, author?: string): string | null {
  const haystack = `${author ?? ""} ${text}`;
  for (const { origin, pattern } of WIRE_PATTERNS) {
    if (pattern.test(haystack)) {
      return origin;
    }
  }
  return null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

export function stripHtml(html: string): string {
  return decodeHtmlEntities(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(block: string, tagName: string): string {
  const escaped = tagName.replace(":", "\\:");
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i");
  const match = block.match(re);
  return match?.[1]?.trim() ?? "";
}

function extractAtomLink(block: string): string {
  const altMatch = block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (altMatch?.[1]) return decodeHtmlEntities(altMatch[1].trim());
  const hrefMatch = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (hrefMatch?.[1]) return decodeHtmlEntities(hrefMatch[1].trim());
  return stripHtml(extractTag(block, "link"));
}

function extractImage(block: string): { url?: string; caption?: string } {
  const mediaMatch = block.match(/<media:(?:content|thumbnail)[^>]*url=["']([^"']+)["'][^>]*>/i);
  const enclosureMatch = block.match(/<enclosure[^>]*type=["']image\/[^"']+["'][^>]*url=["']([^"']+)["'][^>]*>/i);
  const url = mediaMatch?.[1] ?? enclosureMatch?.[1];
  const caption = stripHtml(extractTag(block, "media:description") || extractTag(block, "media:title"));
  return {
    url: url ? decodeHtmlEntities(url.trim()) : undefined,
    caption: caption || undefined,
  };
}

function normalizeIsoDate(raw: string): string {
  if (!raw) return new Date().toISOString();
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? new Date().toISOString() : new Date(parsed).toISOString();
}

const NON_NEWS_PATTERNS: RegExp[] = [
  /\b(?:los\s+mejores\s+memes|memes\s+del|encuesta\s*\||horóscopo|lotería\s+primitiva|bonoloto|euromillones|cuponazo)\b/i,
  /^(?:encuesta|opinión|editorial|blog|tribuna|viñeta)\s*[|:]/i,
  /\b(?:quién\s+va\s+ganando\s+el\s+debate|quién\s+ha\s+ganado\s+el\s+debate)\b/i,
];

export function isNonNewsNoise(title: string, summary = ""): boolean {
  const sample = `${title} ${summary.slice(0, 140)}`;
  return NON_NEWS_PATTERNS.some((re) => re.test(sample));
}

/**
 * Lightweight zero-dependency RSS 2.0 + Atom feed parser designed for Cloudflare Workers.
 */
export function parseFeedXml(xml: string, maxItems = 25): ParsedFeedItem[] {
  const isAtom = /<feed[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);
  const itemRegex = isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi;
  const blocks = xml.match(itemRegex) ?? [];

  const items: ParsedFeedItem[] = [];

  for (const block of blocks.slice(0, maxItems)) {
    const title = stripHtml(extractTag(block, "title"));
    const url = isAtom ? extractAtomLink(block) : stripHtml(extractTag(block, "link"));
    if (!title || !url) continue;

    const rawSummary = isAtom
      ? extractTag(block, "summary") || extractTag(block, "content")
      : extractTag(block, "description") || extractTag(block, "content:encoded");

    const rawContent = isAtom
      ? extractTag(block, "content") || rawSummary
      : extractTag(block, "content:encoded") || rawSummary;

    const summary = stripHtml(rawSummary);
    if (isNonNewsNoise(title, summary)) continue;
    const content = stripHtml(rawContent) || summary || title;
    const author = stripHtml(
      extractTag(block, "dc:creator") || extractTag(block, "author") || extractTag(block, "name")
    );
    const publishedAt = normalizeIsoDate(
      stripHtml(
        isAtom
          ? extractTag(block, "updated") || extractTag(block, "published")
          : extractTag(block, "pubDate") || extractTag(block, "dc:date")
      )
    );
    const { url: imageUrl, caption: imageCaption } = extractImage(block);

    items.push({
      url,
      title,
      summary: summary || title,
      content: `${title}. ${content}`,
      publishedAt,
      imageUrl,
      imageCaption,
      detectedOrigin: detectWireOrigin(`${title} ${content}`, author),
    });
  }

  return items;
}

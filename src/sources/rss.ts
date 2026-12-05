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

/**
 * Named HTML entities that appear in Spanish, French, German and English news feeds.
 * Latin-1 letters are generated below; typographic marks are listed explicitly.
 */
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  iexcl: "¡",
  iquest: "¿",
  ordf: "ª",
  ordm: "º",
  deg: "°",
  middot: "·",
  laquo: "«",
  raquo: "»",
  lsquo: "‘",
  rsquo: "’",
  sbquo: "‚",
  ldquo: "“",
  rdquo: "”",
  bdquo: "„",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  bull: "•",
  euro: "€",
  pound: "£",
  copy: "©",
  reg: "®",
  trade: "™",
  szlig: "ß",
  oelig: "œ",
  OElig: "Œ",
  thinsp: " ",
  ensp: " ",
  emsp: " ",
  shy: "",
  zwj: "",
  zwnj: "",
};

// Accented Latin letters: &aacute; &Eacute; &ntilde; &uuml; &ccedil; &agrave; &ecirc; ...
const ACCENT_MARKS: Record<string, string> = {
  acute: "́",
  grave: "̀",
  circ: "̂",
  tilde: "̃",
  uml: "̈",
  cedil: "̧",
};
for (const base of ["a", "e", "i", "o", "u", "y", "n", "c", "A", "E", "I", "O", "U", "Y", "N", "C"]) {
  for (const [mark, combining] of Object.entries(ACCENT_MARKS)) {
    const composed = `${base}${combining}`.normalize("NFC");
    if (composed.length === 1) {
      NAMED_ENTITIES[`${base}${mark}`] = composed;
    }
  }
}

function decodeEntitiesOnce(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = parseInt(body.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    if (body.startsWith("#")) {
      const code = Number(body.slice(1));
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[body] ?? match;
  });
}

export function decodeHtmlEntities(input: string): string {
  let out = input.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  // Feeds frequently double-encode (e.g. "&amp;oacute;"), so decode until stable (max 3 passes).
  for (let i = 0; i < 3; i += 1) {
    const next = decodeEntitiesOnce(out);
    if (next === out) break;
    out = next;
  }
  return out;
}

export function stripHtml(html: string): string {
  return decodeHtmlEntities(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractTag(block: string, tagName: string): string {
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

export function normalizeIsoDate(raw: string): string {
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
 * Sections out of scope for the prototype (§4.1: «Fuera de alcance: Deportes»), detected from the
 * outlet's own URL structure so no LLM call is spent on them.
 */
const OUT_OF_SCOPE_URL_PATTERNS: RegExp[] = [
  /\/(?:deportes?|sports?|sport|futbol|football|baloncesto|basket|tenis|tennis|motor|motociclismo|formula-?1|f1|ciclismo|golf|atletismo|estadio|liga|champions|mundial-de-futbol)\//i,
  /\/(?:horoscopo|loterias?|sorteos?|gente|corazon|famosos|tv-y-series|television\/programas)\//i,
];

export function isOutOfScopeUrl(url: string): boolean {
  try {
    const path = new URL(url).pathname;
    return OUT_OF_SCOPE_URL_PATTERNS.some((re) => re.test(path));
  } catch {
    return false;
  }
}

/**
 * Entries that link to a data file are not documents to read. AEMET's alert feed opens with
 * «Estado completo de avisos para España», a .tar.gz bundle of every alert: read as news, it
 * looked like an official nationwide alert, reached «Avisos» and triggered live mode.
 */
const DATA_FILE_EXTENSIONS = /\.(?:tar\.gz|tgz|gz|zip|bz2|xz|7z|rar)$/i;

export function isDataFileUrl(url: string): boolean {
  try {
    return DATA_FILE_EXTENSIONS.test(new URL(url).pathname);
  } catch {
    return false;
  }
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
    if (!title || !url || isDataFileUrl(url)) continue;

    const rawSummary = isAtom
      ? extractTag(block, "summary") || extractTag(block, "content")
      : extractTag(block, "description") || extractTag(block, "content:encoded");

    const rawContent = isAtom
      ? extractTag(block, "content") || rawSummary
      : extractTag(block, "content:encoded") || rawSummary;

    const summary = stripHtml(rawSummary);
    if (isNonNewsNoise(title, summary) || isOutOfScopeUrl(url)) continue;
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

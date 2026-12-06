import type { AppContext } from "../ports/context.ts";
import type { EditionStoryView } from "../types.ts";
import { findPublishedStory } from "./api.ts";

/**
 * Shareable story links, runtime-agnostic. The PWA routes with the hash (`/#historia/<id>`), which
 * social crawlers (X, LinkedIn, WhatsApp, Bluesky, Telegram…) never see, so a shared story needs a
 * real path: `/historia/<id>` answers with a small HTML page carrying that story's Open Graph and
 * Twitter Card metadata, built from the already published ficha (key-value store, no LLM call).
 * Crawlers read the metadata; people's browsers run one line of script and land on the ficha.
 *
 * The preview image is always cerocero's own (public/og/<section>.png, see design/og/): outlet
 * photos are not used as og:image while their legal review is pending (ROADMAP §1).
 */

export const SHARE_PREFIX = "/historia/";
export const SITE_NAME = "cerocero";
export const SITE_DESCRIPTION =
  "Portada finita de actualidad en español: hechos confirmados, declaraciones atribuidas y cuestiones abiertas, con cada afirmación enlazada a su fuente.";

export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
const DESCRIPTION_MAX = 200;

/** Section label → image slug (same slugs as the PWA's #seccion/<slug>). */
const OG_IMAGE_BY_SECTION: Record<string, string> = {
  Nacional: "nacional",
  Internacional: "internacional",
  Economía: "economia",
  Tecnología: "tecnologia",
  Ciencia: "ciencia",
  Cultura: "cultura",
};

/** Story IDs are UUIDs (slugs in the demo edition): anything else is not worth a lookup. */
const STORY_ID = /^[A-Za-z0-9_-]{1,128}$/;

export interface ShareMeta {
  title: string;
  /** <title> of the page */
  documentTitle: string;
  description: string;
  url: string;
  type: "article" | "website";
  image: string;
  imageAlt: string;
  section?: string;
  publishedTime?: string;
  modifiedTime?: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Collapses whitespace and shortens to `max` characters (previews show ~200): at the end of a
 * sentence when one ends past half the limit, otherwise at a word boundary with an ellipsis.
 */
export function truncateText(text: string, max = DESCRIPTION_MAX): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const sentenceEnd = Math.max(...[". ", "? ", "! "].map((mark) => clean.slice(0, max).lastIndexOf(mark)));
  if (sentenceEnd > max * 0.5) return clean.slice(0, sentenceEnd + 1);
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.·—-]+$/, "")}…`;
}

export function storySharePath(storyId: string): string {
  return `${SHARE_PREFIX}${encodeURIComponent(storyId)}`;
}

/** Public origin of the request; behind a TLS-terminating proxy (Node, Docker) trust X-Forwarded-Proto. */
export function publicOrigin(request: Request): string {
  const url = new URL(request.url);
  const proto = request.headers.get("X-Forwarded-Proto")?.split(",")[0]?.trim();
  if (url.protocol === "http:" && proto === "https") url.protocol = "https:";
  return url.origin;
}

function validIso(value: string | undefined): string | undefined {
  return value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : undefined;
}

function ogImage(origin: string, section?: string): { image: string; imageAlt: string } {
  const slug = (section && OG_IMAGE_BY_SECTION[section]) || "portada";
  return {
    image: `${origin}/og/${slug}.png`,
    imageAlt: section ? `cerocero · ${section}. Actualidad verificada` : "cerocero · Actualidad verificada",
  };
}

export function buildStoryShareMeta(story: EditionStoryView, origin: string): ShareMeta {
  return {
    title: story.headline,
    documentTitle: `${story.headline} · ${SITE_NAME}`,
    description: truncateText(story.summary || SITE_DESCRIPTION),
    url: `${origin}${storySharePath(story.id)}`,
    type: "article",
    ...ogImage(origin, story.section),
    section: story.section,
    publishedTime: validIso(story.publishedAtIso),
    modifiedTime: validIso(story.updatedAtIso),
  };
}

export function buildSiteShareMeta(origin: string, url = `${origin}/`): ShareMeta {
  return {
    title: `${SITE_NAME} · Actualidad verificada`,
    documentTitle: `${SITE_NAME} · Actualidad verificada`,
    description: SITE_DESCRIPTION,
    url,
    type: "website",
    ...ogImage(origin),
  };
}

/** The <meta> tags for crawlers (Open Graph + Twitter Card), every value escaped. */
export function renderShareMetaTags(meta: ShareMeta): string {
  const tags: Array<[attr: "property" | "name", key: string, value: string | undefined]> = [
    ["name", "description", meta.description],
    ["property", "og:type", meta.type],
    ["property", "og:site_name", SITE_NAME],
    ["property", "og:locale", "es_ES"],
    ["property", "og:title", meta.title],
    ["property", "og:description", meta.description],
    ["property", "og:url", meta.url],
    ["property", "og:image", meta.image],
    ["property", "og:image:type", "image/png"],
    ["property", "og:image:width", String(OG_IMAGE_WIDTH)],
    ["property", "og:image:height", String(OG_IMAGE_HEIGHT)],
    ["property", "og:image:alt", meta.imageAlt],
    ["property", "article:section", meta.section],
    ["property", "article:published_time", meta.publishedTime],
    ["property", "article:modified_time", meta.modifiedTime],
    ["name", "twitter:card", "summary_large_image"],
    ["name", "twitter:title", meta.title],
    ["name", "twitter:description", meta.description],
    ["name", "twitter:image", meta.image],
    ["name", "twitter:image:alt", meta.imageAlt],
  ];
  return tags
    .filter(([, , value]) => value)
    .map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escapeHtml(value!)}">`)
    .join("\n  ");
}

/**
 * A tiny standalone page: metadata for crawlers, a readable fallback without JavaScript and an
 * instant hand-off to the PWA (`appHref`, e.g. /#historia/<id>) for people. No third-party code.
 */
export function renderSharePage(meta: ShareMeta, appHref: string, body: { kicker?: string; heading: string; text: string }): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(meta.documentTitle)}</title>
  <link rel="canonical" href="${escapeHtml(meta.url)}">
  <link rel="icon" href="/icon.svg" type="image/svg+xml">
  <meta name="theme-color" content="#fbfbf8">
  ${renderShareMetaTags(meta)}
  <style>
    body{margin:0;background:#fbfbf8;color:#10172a;font:400 1.0625rem/1.58 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    main{max-width:42.5rem;margin:0 auto;padding:2.5rem 1.25rem}
    .brand{font:700 1.6rem/1 Georgia,serif;letter-spacing:-.04em}
    .brand span{padding:0 .12em;background:linear-gradient(transparent 38%,#ffd84a 38%,#ffd84a 88%,transparent 88%)}
    small{display:block;margin-top:2rem;color:#586174;font-size:.8125rem}
    h1{margin:.35rem 0 .6rem;font:600 2rem/1.15 Georgia,serif}
    a{color:#1f47b8}
  </style>
</head>
<body>
  <main>
    <div class="brand"><span>«cerocero»</span></div>
    ${body.kicker ? `<small>${escapeHtml(body.kicker)}</small>` : ""}
    <h1>${escapeHtml(body.heading)}</h1>
    <p>${escapeHtml(body.text)}</p>
    <p><a id="open" href="${escapeHtml(appHref)}">Abrir en cerocero</a></p>
  </main>
  <script>location.replace(document.getElementById("open").href)</script>
</body>
</html>`;
}

function htmlResponse(html: string, status: number, method: string): Response {
  return new Response(method === "HEAD" ? null : html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": status === 200 ? "public, max-age=300" : "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    },
  });
}

/** Handles GET/HEAD /historia/<id>; returns null for anything else so the platform serves the PWA. */
export async function handleShareRequest(request: Request, { ctx }: { ctx: AppContext }): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(SHARE_PREFIX)) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;

  let storyId = "";
  try {
    storyId = decodeURIComponent(url.pathname.slice(SHARE_PREFIX.length).replace(/\/$/, ""));
  } catch {
    storyId = "";
  }
  const origin = publicOrigin(request);
  const story = STORY_ID.test(storyId) ? await findPublishedStory(ctx, storyId) : null;

  if (!story) {
    // Expired (fichas last three days) or unknown: brand metadata, and the PWA explains it to people
    const meta = { ...buildSiteShareMeta(origin), documentTitle: `Historia no disponible · ${SITE_NAME}` };
    const appHref = STORY_ID.test(storyId) ? `/#historia/${encodeURIComponent(storyId)}` : "/";
    return htmlResponse(
      renderSharePage(meta, appHref, {
        heading: "Esta historia ya no está disponible",
        text: "Las fichas se conservan tres días. La portada de hoy está en cerocero.",
      }),
      404,
      request.method
    );
  }

  const meta = buildStoryShareMeta(story, origin);
  return htmlResponse(
    renderSharePage(meta, `/#historia/${encodeURIComponent(story.id)}`, {
      kicker: story.section,
      heading: story.headline,
      text: meta.description,
    }),
    200,
    request.method
  );
}

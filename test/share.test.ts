import { describe, expect, it, vi } from "vitest";
import {
  buildStoryShareMeta,
  escapeHtml,
  handleShareRequest,
  publicOrigin,
  renderShareMetaTags,
  truncateText,
} from "../src/http/share.ts";
import { handleAppRequest } from "../src/http/app.ts";
import type { AppContext } from "../src/ports/context.ts";
import type { Database } from "../src/ports/database.ts";
import type { KeyValueStore } from "../src/ports/storage.ts";
import type { EditionStoryView } from "../src/types.ts";

function memoryKv(initial: Record<string, string> = {}): KeyValueStore {
  const data = new Map(Object.entries(initial));
  return {
    get: vi.fn(async (key: string) => data.get(key) ?? null),
    put: async (key, value) => void data.set(key, value),
    delete: async (key) => void data.delete(key),
  };
}

function deps(kv: KeyValueStore, environment = "production") {
  const ctx: AppContext = {
    config: { environment },
    db: {} as Database,
    kv,
    llm: { isConfigured: () => true, generateJson: vi.fn() },
  };
  return { ctx, jobs: { start: vi.fn(), status: vi.fn() } };
}

const STORY_ID = "223a8dc9-27ec-4f3e-9855-43a126ba4499";

function story(overrides: Partial<EditionStoryView> = {}): EditionStoryView {
  return {
    id: STORY_ID,
    section: "Economía",
    headline: 'El "IPC" baja <script>alert(1)</script> & sube el pan',
    summary: "El índice de precios bajó en noviembre. Según el INE, la electricidad explica la mitad.",
    meta: "",
    image: "https://medio.example/foto.jpg",
    publishedAt: "08:00",
    publishedAtIso: "2026-12-05T07:00:00.000Z",
    updatedAt: "09:30",
    updatedAtIso: "2026-12-05T08:30:00.000Z",
    sourcesCount: 3,
    independentOrigins: 2,
    body: [],
    claims: { confirmado: [], segun: [], enDisputa: [], abierto: [] },
    timeline: [],
    sources: { oficiales: [], propia: [], teletipo: [] },
    related: [],
    ...overrides,
  };
}

const get = (path: string, init: RequestInit = {}) => new Request(`https://cerocero.org${path}`, init);
const meta = (html: string, key: string) =>
  html.match(new RegExp(`<meta (?:property|name)="${key.replace(/[.:]/g, "\\$&")}" content="([^"]*)">`))?.[1];

describe("share metadata", () => {
  it("escapes everything that comes from the story", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
    const tags = renderShareMetaTags(buildStoryShareMeta(story(), "https://cerocero.org"));
    expect(tags).not.toContain("<script>");
    expect(tags).toContain(
      'content="El &quot;IPC&quot; baja &lt;script&gt;alert(1)&lt;/script&gt; &amp; sube el pan"'
    );
  });

  it("describes the story as an article with cerocero's own image, never the outlet photo", () => {
    const m = buildStoryShareMeta(story(), "https://cerocero.org");
    expect(m).toMatchObject({
      type: "article",
      url: `https://cerocero.org/historia/${STORY_ID}`,
      image: "https://cerocero.org/og/economia.png",
      section: "Economía",
      publishedTime: "2026-12-05T07:00:00.000Z",
      modifiedTime: "2026-12-05T08:30:00.000Z",
    });
    expect(renderShareMetaTags(m)).not.toContain("medio.example");
  });

  it("falls back to the generic image and skips missing or invalid dates", () => {
    const m = buildStoryShareMeta(story({ section: "Deportes", publishedAtIso: undefined, updatedAtIso: "ayer" }), "https://x.test");
    expect(m.image).toBe("https://x.test/og/portada.png");
    const tags = renderShareMetaTags(m);
    expect(tags).not.toContain("article:published_time");
    expect(tags).not.toContain("article:modified_time");
  });

  it("shortens long summaries at a sentence end, or at a word with an ellipsis", () => {
    expect(truncateText("Corto.")).toBe("Corto.");
    const sentences = `${"a".repeat(150)}. ${"b".repeat(100)}`;
    expect(truncateText(sentences)).toBe(`${"a".repeat(150)}.`);
    const words = Array.from({ length: 60 }, () => "palabra").join(" ");
    const cut = truncateText(words);
    expect(cut.length).toBeLessThanOrEqual(200);
    expect(cut.endsWith("palabra…")).toBe(true);
  });

  it("uses https behind a TLS-terminating proxy", () => {
    const req = new Request("http://cerocero.org/historia/x", { headers: { "X-Forwarded-Proto": "https" } });
    expect(publicOrigin(req)).toBe("https://cerocero.org");
    expect(publicOrigin(new Request("http://localhost:8787/historia/x"))).toBe("http://localhost:8787");
  });
});

describe("handleShareRequest", () => {
  it("serves the story page with Open Graph and Twitter Card tags and hands people over to the PWA", async () => {
    const kv = memoryKv({ [`story:${STORY_ID}`]: JSON.stringify(story()) });
    const res = (await handleShareRequest(get(`/historia/${STORY_ID}`), deps(kv)))!;
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    const html = await res.text();
    expect(meta(html, "og:title")).toBe("El &quot;IPC&quot; baja &lt;script&gt;alert(1)&lt;/script&gt; &amp; sube el pan");
    expect(meta(html, "og:description")).toBe(story().summary);
    expect(meta(html, "og:url")).toBe(`https://cerocero.org/historia/${STORY_ID}`);
    expect(meta(html, "og:type")).toBe("article");
    expect(meta(html, "og:site_name")).toBe("cerocero");
    expect(meta(html, "og:locale")).toBe("es_ES");
    expect(meta(html, "og:image")).toBe("https://cerocero.org/og/economia.png");
    expect(meta(html, "twitter:card")).toBe("summary_large_image");
    expect(meta(html, "article:published_time")).toBe("2026-12-05T07:00:00.000Z");
    expect(html).toContain(`href="/#historia/${STORY_ID}"`);
    // The only script is the hand-off; the headline never reaches it unescaped
    expect(html.match(/<script>/g)).toHaveLength(1);
    expect(html).not.toContain("<script>alert");
  });

  it("answers 404 with the site's metadata when the story is gone, still opening the PWA", async () => {
    const res = (await handleShareRequest(get("/historia/no-existe"), deps(memoryKv())))!;
    expect(res.status).toBe(404);
    const html = await res.text();
    expect(meta(html, "og:type")).toBe("website");
    expect(meta(html, "og:image")).toBe("https://cerocero.org/og/portada.png");
    expect(html).toContain('href="/#historia/no-existe"');
  });

  it("does not look up malformed IDs", async () => {
    const kv = memoryKv();
    const res = (await handleShareRequest(get("/historia/%3Cscript%3E"), deps(kv)))!;
    expect(res.status).toBe(404);
    expect(kv.get).not.toHaveBeenCalledWith(expect.stringContaining("story:"));
    expect(await res.text()).toContain('href="/"');
    expect((await handleShareRequest(get("/historia/%E0%A4%A"), deps(kv)))!.status).toBe(404);
  });

  it("answers HEAD without a body and leaves other paths and methods to the platform", async () => {
    const kv = memoryKv({ [`story:${STORY_ID}`]: JSON.stringify(story()) });
    const head = (await handleShareRequest(get(`/historia/${STORY_ID}`, { method: "HEAD" }), deps(kv)))!;
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect(await handleShareRequest(get("/"), deps(kv))).toBeNull();
    expect(await handleShareRequest(get("/historias"), deps(kv))).toBeNull();
    expect(await handleShareRequest(get(`/historia/${STORY_ID}`, { method: "POST" }), deps(kv))).toBeNull();
  });

  it("is reachable through the portable app handler, next to the API", async () => {
    const kv = memoryKv({ [`story:${STORY_ID}`]: JSON.stringify(story()) });
    expect((await handleAppRequest(get(`/historia/${STORY_ID}`), deps(kv)))?.status).toBe(200);
    expect((await handleAppRequest(get(`/api/stories/${STORY_ID}`), deps(kv)))?.status).toBe(200);
    expect(await handleAppRequest(get("/app.js"), deps(kv))).toBeNull();
  });

  it("only uses the demo edition in local development", async () => {
    expect((await handleShareRequest(get("/historia/reforma-cercanias"), deps(memoryKv())))!.status).toBe(404);
    expect((await handleShareRequest(get("/historia/reforma-cercanias"), deps(memoryKv(), "development")))!.status).toBe(200);
  });
});

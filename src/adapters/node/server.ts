import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import type { ApiDeps } from "../../http/api.ts";
import { handleAppRequest } from "../../http/app.ts";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

/** Files that must always be revalidated so readers get new versions of the app shell. */
const NO_CACHE = new Set(["/index.html", "/sw.js", "/manifest.webmanifest"]);

async function toWebRequest(req: IncomingMessage): Promise<Request> {
  const url = `http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`;
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) value.forEach((v) => headers.append(name, v));
    else if (value !== undefined) headers.set(name, value);
  }
  const method = req.method ?? "GET";
  if (method === "GET" || method === "HEAD") return new Request(url, { method, headers });
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return new Request(url, { method, headers, body: Buffer.concat(chunks) });
}

async function writeResponse(res: ServerResponse, response: Response, method: string): Promise<void> {
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  res.writeHead(response.status, headers);
  if (method === "HEAD" || response.body === null) {
    res.end();
    return;
  }
  res.end(Buffer.from(await response.arrayBuffer()));
}

/**
 * The PWA: `/` is the root index.html, everything else comes from public/. Paths without an
 * extension fall back to index.html (single-page application, like Workers Static Assets).
 */
export async function serveStatic(appRoot: string, pathname: string): Promise<Response> {
  const publicDir = resolve(appRoot, "public");
  const indexFile = resolve(appRoot, "index.html");
  let file: string | null = null;
  let logicalPath = pathname;

  if (pathname === "/" || pathname === "/index.html") {
    file = indexFile;
    logicalPath = "/index.html";
  } else {
    const candidate = resolve(publicDir, "." + decodeURIComponent(pathname));
    if (candidate.startsWith(publicDir + sep)) {
      const info = await stat(candidate).catch(() => null);
      if (info?.isFile()) file = candidate;
    }
    if (!file && !extname(pathname)) {
      file = indexFile;
      logicalPath = "/index.html";
    }
  }

  if (!file) return new Response("No encontrado", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const body = await readFile(file);
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": CONTENT_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": NO_CACHE.has(logicalPath) ? "no-cache" : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** HTTP server: the portable API and share pages first, then the PWA. */
export function createHttpServer(deps: ApiDeps, appRoot: string): Server {
  return createServer(async (req, res) => {
    const method = req.method ?? "GET";
    try {
      const request = await toWebRequest(req);
      const response =
        (await handleAppRequest(request, deps)) ?? (await serveStatic(appRoot, new URL(request.url).pathname));
      await writeResponse(res, response, method);
    } catch (err) {
      console.error(JSON.stringify({ event: "http_error", url: req.url, error: err instanceof Error ? err.message : String(err) }));
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Error interno" }));
    }
  });
}


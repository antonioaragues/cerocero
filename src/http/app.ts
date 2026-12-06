import { handleApiRequest, type ApiDeps } from "./api.ts";
import { handleShareRequest } from "./share.ts";

/**
 * Everything the server answers itself, runtime-agnostic: the API (/api/*) and the shareable story
 * pages (/historia/<id>). Returns null for the rest so each platform serves the PWA's static files.
 */
export async function handleAppRequest(request: Request, deps: ApiDeps): Promise<Response | null> {
  return (await handleApiRequest(request, deps)) ?? (await handleShareRequest(request, deps));
}

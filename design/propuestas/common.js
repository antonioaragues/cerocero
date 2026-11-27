/**
 * Shared helpers for the design proposals: they read the real current edition (/api/edition)
 * and the reader's local visit marks, without writing anything.
 */

export const SECTIONS = ["Nacional", "Internacional", "Economía", "Tecnología", "Ciencia", "Cultura"];

export function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function ago(iso) {
  const ms = Date.now() - Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return "ahora";
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.floor(h / 24)} d`;
}

export function hour(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
}

export async function loadEdition() {
  const res = await fetch("/api/edition", { cache: "no-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Front page stories in order (featured first, then «También hoy»), as full story views. */
export function frontStories(e) {
  const byId = e.storiesById || {};
  const compact = e.compact.map((c) => byId[c.id]).filter(Boolean);
  return [...e.featured, ...compact];
}

export function sectionStories(e, label) {
  const ids = (e.sections && e.sections[label]) || [];
  return ids.map((id) => e.storiesById?.[id]).filter(Boolean);
}

export function claimCounts(story) {
  const c = story.claims || {};
  return {
    confirmado: c.confirmado?.length ?? 0,
    segun: c.segun?.length ?? 0,
    enDisputa: c.enDisputa?.length ?? 0,
    abierto: c.abierto?.length ?? 0,
  };
}

/** Reader context from the real app's localStorage (read-only). */
export function readerContext() {
  try {
    const last = localStorage.getItem("portada:lastVisitIso");
    const seen = JSON.parse(localStorage.getItem("portada:storySeenMap") || "{}");
    return { lastVisitIso: last, seen };
  } catch {
    return { lastVisitIso: null, seen: {} };
  }
}

/** «nuevo» if published after the last visit, «actualizado» if it changed after it. */
export function freshness(story, ctx) {
  if (!ctx.lastVisitIso) return null;
  const last = Date.parse(ctx.lastVisitIso);
  const updated = Date.parse(story.updatedAtIso || "");
  if (Number.isNaN(updated) || updated <= last) return null;
  return story.timeline && story.timeline.length > 1 ? "actualizado" : "nuevo";
}

export function storyLink(story) {
  return `/#historia/${encodeURIComponent(story.id)}`;
}

export function proposalNav(current) {
  const items = [
    ["/", "Actual"],
    ["/design/propuestas/a-briefing.html", "A · Briefing"],
    ["/design/propuestas/b-certeza.html", "B · Mapa de certeza"],
    ["/design/propuestas/c-mesa-en-vivo.html", "C · Mesa en vivo"],
  ];
  return `<nav class="proposal-switcher" aria-label="Propuestas de diseño">${items
    .map(([href, label]) => `<a href="${href}"${label.startsWith(current) ? ' aria-current="page"' : ""}>${label}</a>`)
    .join("")}</nav>`;
}

export const SWITCHER_CSS = `
.proposal-switcher{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);z-index:99;display:flex;gap:2px;padding:3px;border-radius:999px;background:rgba(18,20,19,.92);font:500 13px/1 "IBM Plex Sans",system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.18)}
.proposal-switcher a{color:#d9dbd6;text-decoration:none;padding:8px 12px;border-radius:999px;white-space:nowrap}
.proposal-switcher a[aria-current]{background:#f9f9f7;color:#121413}
@media (max-width:600px){.proposal-switcher{left:8px;right:8px;transform:none;overflow-x:auto}}
`;

/**
 * cerocero · Briefing, identidad «Literal + Al día»
 *
 * List policy (ESPECIFICACIONES §4.1):
 * - «Lo importante»: the edition's front list, ordered by importance (computed server-side with
 *   activity decay, so stories rotate on their own). Stories read in a previous visit and unchanged
 *   since sink into a folded «Ya leídas» group; if they change, they come back with «Actualizado».
 * - «El resto del día»: every other story with news in the last 24 h, newest first.
 * - The reader's memory (last visit, stories read) lives only in this device (localStorage).
 * - Pending counter: stories of «Lo importante» not yet read in this visit. A story counts as read
 *   once opened, or once the reader scrolls past it; reaching «Estás al día» clears the rest.
 *   Scrolling past is kept only for this visit: «Ya leídas» still means opened (§4.1).
 */

const VISIT_KEY = "portada:lastVisitIso";
const STORY_SEEN_KEY = "portada:storySeenMap";

const POLL_INTERVAL_MS = 2 * 60 * 1000;
const CLOCK_INTERVAL_MS = 30 * 1000;
const AUTO_APPLY_MAX_SCROLL = 160;
const DAY_INITIAL_ROWS = 12;

const SECTION_BY_SLUG = {
  nacional: "Nacional",
  internacional: "Internacional",
  economia: "Economía",
  tecnologia: "Tecnología",
  ciencia: "Ciencia",
  cultura: "Cultura",
};
const SLUG_BY_SECTION = Object.fromEntries(Object.entries(SECTION_BY_SLUG).map(([slug, label]) => [label, slug]));
const LIST_LABELS = { Portada: "Lo importante", Día: "Todo el día" };

const state = {
  data: null,
  pending: null,
  offline: false,
  route: { view: "list", list: "Portada", storyId: null },
  currentHash: "#",
  lastListHash: "#",
  /** Ordered story IDs of the last list shown, for «Anterior / Siguiente» */
  listContext: { list: "Portada", ids: [] },
  scrollByHash: {},
  dayExpanded: false,
  storyCache: {},
  visitMode: "first", // "first" | "recent" | "long"
  previousVisitIso: null,
  /** Read marks as they were when this session started: lists never reshuffle while reading */
  seenAtStart: {},
  /** Front stories scrolled past in this visit (not persisted) */
  glanced: new Set(),
  /** The reader has scrolled the front page at least once since it was rendered */
  frontScrolled: false,
  /** «Cómo leer cerocero» closed during this first visit */
  legendDismissed: false,
};

const appRoot = document.getElementById("app-root");
const headerEl = document.getElementById("site-header");
const pendingEl = document.getElementById("pending-count");
const railEl = document.getElementById("reading-rail");
const sideEl = document.getElementById("side-notes");
const updateBarEl = document.getElementById("edition-update-bar");
const chips = [...document.querySelectorAll(".chip")];

/* --------------------------------------------------------------------------
   Utilities
   -------------------------------------------------------------------------- */

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function hour(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
}

function ago(iso) {
  const ms = Date.now() - Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return "ahora mismo";
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? "hace 1 día" : `hace ${d} días`;
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

function storyHref(id) {
  return `#historia/${encodeURIComponent(id)}`;
}

/** Real path for sharing: crawlers ignore the hash, /historia/<id> carries the story's metadata. */
function storyShareUrl(id) {
  return `${location.origin}/historia/${encodeURIComponent(id)}`;
}

function listHref(list) {
  if (list === "Portada") return "#";
  if (list === "Día") return "#dia";
  return `#seccion/${SLUG_BY_SECTION[list]}`;
}

/* --------------------------------------------------------------------------
   Reader memory (this device only — §4.1)
   -------------------------------------------------------------------------- */

function readSeenMap() {
  try {
    return JSON.parse(localStorage.getItem(STORY_SEEN_KEY) || "{}");
  } catch {
    return {};
  }
}

function markStorySeen(id) {
  try {
    const map = readSeenMap();
    map[id] = new Date().toISOString();
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const [key, iso] of Object.entries(map)) {
      if (Date.parse(iso) < weekAgo) delete map[key];
    }
    localStorage.setItem(STORY_SEEN_KEY, JSON.stringify(map));
  } catch {
    // Private browsing: reading still works, it just is not remembered
  }
}

/** What this device remembers right now, for the privacy page. null when storage is blocked. */
function readingMemory() {
  try {
    return { seen: Object.keys(readSeenMap()).length, visitIso: localStorage.getItem(VISIT_KEY) };
  } catch {
    return null;
  }
}

/** «Borrar mi historial de lectura»: forget everything, including what this visit already marked. */
function clearReadingMemory() {
  try {
    localStorage.removeItem(VISIT_KEY);
    localStorage.removeItem(STORY_SEEN_KEY);
  } catch {
    // Nothing stored if storage is blocked
  }
  state.seenAtStart = {};
  state.glanced = new Set();
  state.visitMode = "first";
  state.previousVisitIso = null;
  state.legendDismissed = false;
}

function computeVisitContext() {
  state.seenAtStart = readSeenMap();
  try {
    const previousIso = localStorage.getItem(VISIT_KEY);
    localStorage.setItem(VISIT_KEY, new Date().toISOString());
    const prevMs = previousIso ? Date.parse(previousIso) : Number.NaN;
    if (!previousIso || Number.isNaN(prevMs)) return;
    state.previousVisitIso = previousIso;
    state.visitMode = (Date.now() - prevMs) / 3_600_000 > 48 ? "long" : "recent";
  } catch {
    // First-visit behaviour
  }
}

/** Read in an earlier visit and nothing substantial changed since. */
function isReadUnchanged(story) {
  const seen = state.seenAtStart[story.id];
  if (!seen) return false;
  const updated = Date.parse(story.updatedAtIso || "");
  return Number.isNaN(updated) || Date.parse(seen) >= updated;
}

/** Opened after its latest change (in this visit or an earlier one). */
function isUpToDate(story) {
  const seen = readSeenMap()[story.id];
  if (!seen) return false;
  const updated = Date.parse(story.updatedAtIso || "");
  return Number.isNaN(updated) || Date.parse(seen) >= updated;
}

/** Read at any moment (including this session): shown quieter, never moved. */
function isReadNow(story) {
  return Boolean(readSeenMap()[story.id]);
}

/** «Nuevo» / «Actualizado» relative to the reader's last visit or last reading. */
function freshnessFlag(story) {
  const updated = Date.parse(story.updatedAtIso || "");
  if (Number.isNaN(updated)) return null;
  const seen = state.seenAtStart[story.id];
  if (seen && updated > Date.parse(seen)) return "Actualizado";
  if (!state.previousVisitIso || updated <= Date.parse(state.previousVisitIso)) return null;
  const timelineLength = story.timelineCount ?? story.timeline?.length ?? 0;
  return seen || timelineLength > 1 ? "Actualizado" : "Nuevo";
}

/* --------------------------------------------------------------------------
   Data access
   -------------------------------------------------------------------------- */

function storyById(id) {
  const d = state.data;
  if (!d || !id) return null;
  // A full story fetched on open beats the light version carried by the edition
  return state.storyCache[id] || d.featured.find((s) => s.id === id) || d.storiesById?.[id] || null;
}

function frontStories() {
  const d = state.data;
  const compact = d.compact.map((c) => d.storiesById?.[c.id]).filter(Boolean);
  return [...d.featured, ...compact];
}

function sectionStories(label) {
  const d = state.data;
  const ids = d.sections?.[label];
  if (Array.isArray(ids)) return ids.map((id) => d.storiesById?.[id]).filter(Boolean);
  return frontStories().filter((s) => s.section === label);
}

/** Every story with news today, newest first: front page + «El resto del día». */
function wholeDay() {
  const d = state.data;
  const front = frontStories().map((s) => ({
    id: s.id,
    section: s.section,
    headline: s.headline,
    summary: s.summary,
    meta: s.meta,
    updatedAtIso: s.updatedAtIso,
    isLive: s.isLive,
    onFront: true,
  }));
  return [...front, ...(d.day || [])].sort(
    (a, b) => (Date.parse(b.updatedAtIso) || 0) - (Date.parse(a.updatedAtIso) || 0)
  );
}

async function fetchStory(id) {
  const res = await fetch(`/api/stories/${encodeURIComponent(id)}`, { headers: { Accept: "application/json" } });
  if (!res.ok) return null;
  const story = await res.json();
  state.storyCache[id] = story;
  return story;
}

/* --------------------------------------------------------------------------
   Header
   -------------------------------------------------------------------------- */

function freshnessText() {
  const d = state.data;
  if (!d) return "";
  const parts = [`Edición de las ${d.editionTime}`, ago(d.publishedAtIso)];
  if (d.isDemoData) parts.push("datos de demostración");
  if (state.offline) parts.push("sin conexión");
  return parts.filter(Boolean).join(" · ");
}

function setFreshness(text) {
  for (const el of document.querySelectorAll("[data-freshness]")) el.textContent = text;
}

function renderHeader() {
  if (state.data) setFreshness(freshnessText());
  renderReading();

  const r = state.route;
  const story = r.view === "story" ? storyById(r.storyId) : null;
  for (const chip of chips) {
    const isCurrent = r.view === "list" && chip.dataset.section === r.list;
    chip.toggleAttribute("aria-current", false);
    if (isCurrent) chip.setAttribute("aria-current", "page");
    chip.dataset.context = String(Boolean(story && chip.dataset.section === story.section));
    if (isCurrent) chip.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

/* --------------------------------------------------------------------------
   Reading progress: pending counter, reading index (left margin), notes (right margin)
   -------------------------------------------------------------------------- */

/** «Lo importante» stories shown in the main list (read-and-unchanged ones are folded away). */
function frontFresh() {
  return state.data ? splitRead(frontStories()).fresh : [];
}

function isDoneThisVisit(story) {
  return state.glanced.has(story.id) || isUpToDate(story);
}

function pendingFront() {
  return frontFresh().filter((s) => !isDoneThisVisit(s));
}

function renderReading() {
  if (!state.data) {
    pendingEl.hidden = true;
    railEl.innerHTML = "";
    return;
  }
  const fresh = frontFresh();
  const pending = pendingFront();
  const n = pending.length;

  pendingEl.hidden = false;
  pendingEl.textContent = n === 0 ? "Al día" : plural(n, "pendiente", "pendientes");
  pendingEl.classList.toggle("is-zero", n === 0);
  pendingEl.setAttribute(
    "aria-label",
    n === 0 ? "Estás al día en Lo importante" : `${plural(n, "historia", "historias")} de Lo importante por leer`
  );

  // The countdown belongs to «Lo importante»: on its list and on stories opened from it.
  // Elsewhere the left margin stays empty (or, in sections, the page uses the full width).
  const r = state.route;
  const inFront =
    (r.view === "list" && r.list === "Portada") ||
    (r.view === "story" && state.listContext.list === "Portada" && fresh.some((s) => s.id === r.storyId));
  document.body.dataset.countdown = String(inFront && fresh.length > 0);
  if (!inFront || !fresh.length) {
    railEl.innerHTML = "";
    return;
  }
  let next = null;
  if (r.view === "story") {
    const idx = fresh.findIndex((s) => s.id === r.storyId);
    next = fresh.slice(idx + 1).find((s) => !isDoneThisVisit(s)) || pending.find((s) => s.id !== r.storyId) || null;
  }
  railEl.innerHTML = `
    <div class="countdown">
      <a class="countdown-n tabular" href="#" aria-label="${
        n === 0 ? "Estás al día en Lo importante" : `${plural(n, "historia", "historias")} de Lo importante por leer`
      }">«${n}»</a>
      <span class="countdown-label">${n === 0 ? "Estás al día" : `${n === 1 ? "pendiente" : "pendientes"} en Lo importante`}</span>
      ${
        next
          ? `<a class="countdown-next" href="${storyHref(next.id)}"><small>Siguiente</small>${esc(next.headline)}</a>`
          : ""
      }
    </div>`;
}

/** Right margin outside a story: «Cómo leer cerocero» only on the front page of a first visit, until closed. */
function renderSideDefault() {
  const r = state.route;
  const show =
    state.data && state.visitMode === "first" && !state.legendDismissed && r.view === "list" && r.list === "Portada";
  sideEl.innerHTML = show
    ? `
    <div class="side-card">
      <button type="button" class="side-close" data-dismiss-legend aria-label="Cerrar la explicación">×</button>
      <p class="side-title">Cómo leer cerocero</p>
      <p class="side-text"><mark class="side-mark">Lo subrayado</mark> es el fragmento literal del documento original, enlazado a su fuente.</p>
      <ul class="side-legend">
        <li style="--state: var(--state-confirmed)">Confirmado: lo documentan fuentes independientes</li>
        <li style="--state: var(--state-attributed)">Según: lo afirma alguien, atribuido</li>
        <li style="--state: var(--state-disputed)">En disputa: las fuentes discrepan</li>
        <li style="--state: var(--state-open)">Abierto: nadie lo ha documentado aún</li>
      </ul>
      <p class="side-foot">Solo aparece en tu primera visita. Siempre está en <a href="#como-se-elabora">Cómo se elabora</a>.</p>
    </div>`
    : "";
}

function renderSideSources(story) {
  const group = (title, items) =>
    items?.length
      ? `<p class="side-sub">${esc(title)}</p><ul class="side-sources">${items
          .map(
            (s) =>
              `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a>${
                s.detail ? `<span class="note">${esc(s.detail)}</span>` : ""
              }</li>`
          )
          .join("")}</ul>`
      : "";
  sideEl.innerHTML = `
    <p class="side-title tabular">${plural(story.sourcesCount, "fuente", "fuentes")} · ${plural(
      story.independentOrigins,
      "origen independiente",
      "orígenes independientes"
    )}</p>
    ${group("Oficiales", story.sources?.oficiales)}
    ${group("Información propia", story.sources?.propia)}
    ${group("Mismo teletipo", story.sources?.teletipo)}
    ${group("Agregadores", story.sources?.reproducciones)}
    <p class="side-text side-note">Los medios que reproducen el mismo teletipo cuentan como un solo origen. Un agregador cuenta como el medio al que enlaza.</p>`;
}

/** Front page: stories scrolled past count as read for this visit; reaching the end clears the rest. */
function trackFrontReading() {
  const r = state.route;
  if (!state.data || r.view !== "list" || r.list !== "Portada") return;
  const line = window.innerHeight * 0.35;
  let changed = false;
  for (const el of appRoot.querySelectorAll(".brief > .brief-item[data-id]")) {
    const id = el.dataset.id;
    if (!state.glanced.has(id) && el.getBoundingClientRect().bottom < line) {
      state.glanced.add(id);
      changed = true;
    }
  }
  const end = document.getElementById("front-end");
  if (state.frontScrolled && end && end.getBoundingClientRect().top < window.innerHeight - 40) {
    for (const s of frontFresh()) {
      if (!state.glanced.has(s.id)) {
        state.glanced.add(s.id);
        changed = true;
      }
    }
  }
  if (changed) renderReading();
}

/* --------------------------------------------------------------------------
   Lists
   -------------------------------------------------------------------------- */

function kicker(story, { withSection = true } = {}) {
  const flag = freshnessFlag(story);
  return `
    <div class="kicker">
      ${flag ? `<span class="flag ${flag === "Actualizado" ? "is-update" : ""}">${flag}</span>` : ""}
      ${story.isLive ? `<span class="live">En directo</span>` : ""}
      ${withSection ? `<span>${esc(story.section)}</span>` : ""}
      <span>${esc(ago(story.updatedAtIso))}</span>
    </div>`;
}

function claimCountsOf(story) {
  if (story.claimCounts) return story.claimCounts;
  const c = story.claims || {};
  return {
    confirmado: c.confirmado?.length ?? 0,
    segun: c.segun?.length ?? 0,
    enDisputa: c.enDisputa?.length ?? 0,
    abierto: c.abierto?.length ?? 0,
  };
}

function verificationLine(story) {
  const c = claimCountsOf(story);
  const confirmed = c.confirmado;
  const open = c.abierto + c.enDisputa;
  return [
    plural(story.independentOrigins, "origen", "orígenes"),
    confirmed ? `<span class="ok">${confirmed} confirmado</span>` : "sin confirmar aún",
    open ? `${open} sin resolver` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function briefItem(story, { lead = false, withSection = true } = {}) {
  const read = isReadNow(story);
  return `
    <li class="brief-item${lead ? " is-lead" : ""}${read ? " is-read" : ""}" data-id="${esc(story.id)}">
      <a class="brief-link" href="${storyHref(story.id)}">
        <div class="brief-body">
          ${kicker(story, { withSection })}
          <h3 class="brief-headline">${esc(story.headline)}</h3>
          ${
            lead && story.image
              ? `<figure class="brief-figure"><div class="frame"><img src="${esc(story.image)}" alt="${esc(story.imageAlt || "")}" referrerpolicy="no-referrer"></div>${
                  story.credit ? `<figcaption>Foto: ${esc(story.credit)}</figcaption>` : ""
                }</figure>`
              : ""
          }
          <p class="brief-summary">${esc(story.summary)}</p>
          <p class="brief-meta">${verificationLine(story)}</p>
        </div>
      </a>
      ${iconButton("share", story.id)}
    </li>`;
}

function dayRow(item) {
  const read = Boolean(readSeenMap()[item.id]);
  return `
    <li class="day-row${read ? " is-read" : ""}">
      <a href="${storyHref(item.id)}">
        <time class="day-time" datetime="${esc(item.updatedAtIso)}">${esc(hour(item.updatedAtIso))}</time>
        <span>
          <span class="day-headline">${esc(item.headline)}</span>
          <span class="day-sub">${item.isLive ? '<span class="live">En directo</span> · ' : ""}${esc(item.section)}${
            item.onFront ? " · en Lo importante" : ""
          } · ${esc(item.meta)}</span>
        </span>
      </a>
      ${iconButton("share", item.id)}
    </li>`;
}

/** Splits a list into unread (numbered) and read-and-unchanged (folded). */
function splitRead(stories) {
  const fresh = [];
  const read = [];
  for (const s of stories) (isReadUnchanged(s) ? read : fresh).push(s);
  return { fresh, read };
}

function renderBriefList(stories, { leadFirst, withSection }) {
  const { fresh, read } = splitRead(stories);
  state.listContext.ids = [...fresh, ...read].map((s) => s.id);
  const freshHtml = fresh.map((s, i) => briefItem(s, { lead: leadFirst && i === 0, withSection })).join("");
  const readHtml = read.length
    ? `<details class="read-group">
         <summary>Ya leídas, sin cambios desde entonces (${read.length})</summary>
         <ol class="brief">${read.map((s) => briefItem(s, { withSection })).join("")}</ol>
       </details>`
    : "";
  return { html: `<ol class="brief">${freshHtml}</ol>${readHtml}`, freshCount: fresh.length };
}

function catchupSentence(stories) {
  const d = state.data;
  if (state.visitMode === "long" && d.sinceLastVisit?.longGapSummary) {
    return `<p class="catchup"><strong>Desde tu última visita:</strong> ${esc(d.sinceLastVisit.longGapSummary)}</p>`;
  }
  if (state.visitMode === "recent") {
    const changed = stories.filter((s) => freshnessFlag(s)).length;
    return changed
      ? `<p class="catchup">Desde tu última visita, a las ${esc(hour(state.previousVisitIso))}, hay <strong>${plural(
          changed,
          "historia nueva o actualizada",
          "historias nuevas o actualizadas"
        )}</strong>.</p>`
      : `<p class="catchup">Nada sustancial ha cambiado desde tu última visita, a las ${esc(hour(state.previousVisitIso))}.</p>`;
  }
  return `<p class="catchup">Las <strong>${plural(stories.length, "historia", "historias")}</strong> que importan ahora, por orden de importancia.</p>`;
}

function renderAlerts() {
  const alerts = state.data.alerts || [];
  if (!alerts.length) return "";
  return `
    <section class="alerts" aria-label="Avisos">
      <h2>Avisos</h2>
      ${alerts
        .map(
          (a) =>
            `<a href="${storyHref(a.storyId)}">${esc(a.shortTitle || a.title)} <span class="source">(${esc(a.shortSource)})</span></a>`
        )
        .join("")}
    </section>`;
}

function renderDayBlock(items, { title, intro }) {
  if (!items.length) return "";
  const visible = state.dayExpanded ? items : items.slice(0, DAY_INITIAL_ROWS);
  const rest = items.length - visible.length;
  return `
    <section class="day" aria-label="${esc(title)}">
      <h2>${esc(title)}</h2>
      <p class="day-intro">${intro}</p>
      <ol class="day-list">${visible.map(dayRow).join("")}</ol>
      ${rest > 0 ? `<button type="button" class="more" data-expand-day>Ver ${plural(rest, "historia más", "historias más")}</button>` : ""}
    </section>`;
}

function renderFront() {
  const d = state.data;
  const stories = frontStories();
  state.listContext.list = "Portada";
  if (!stories.length && !(d.day || []).length) {
    appRoot.innerHTML = `<div class="empty"><p>Todavía no hay historias en esta edición</p><small>La portada se completa en cuanto se verifican las primeras fuentes.</small></div>`;
    return;
  }
  const list = renderBriefList(stories, { leadFirst: true, withSection: true });
  const dayItems = d.day || [];
  state.frontScrolled = false;
  appRoot.innerHTML = `
    <p class="edition-line" data-freshness>${esc(freshnessText())}</p>
    ${catchupSentence(stories)}
    ${renderAlerts()}
    <h2 class="list-title"><span>Lo importante</span><span class="tabular">${plural(stories.length, "historia", "historias")}</span></h2>
    ${list.html}
    <footer class="end" id="front-end">
      <span class="end-zero tabular" aria-hidden="true">«0»</span>
      <p><span class="sr-only">Cero </span>pendientes</p>
      <small>Estás al día. <span>Edición de las ${esc(d.editionTime)} · ${d.totalSources} fuentes · se actualiza sola ·</span> <a href="#como-se-elabora">Cómo se elabora</a> <span>·</span> <a href="#privacidad">Privacidad</a></small>
    </footer>
    ${renderDayBlock(dayItems, {
      title: "El resto del día",
      intro: `Todo lo demás con novedades en las últimas 24 horas, lo más reciente primero. Las historias entran y salen de <em>Lo importante</em> según su importancia.`,
    })}`;
}

/** Disputed and open questions of a story: light stories carry them; full ones (demo) have claims. */
function openQuestionsOf(story) {
  if (Array.isArray(story.openQuestions)) return story.openQuestions;
  const c = story.claims || {};
  return [
    ...(c.enDisputa || []).map((x) => ({ state: "en-disputa", text: x.text })),
    ...(c.abierto || []).map((x) => ({ state: "abierto", text: x.text })),
  ].slice(0, 3);
}

function sectionItem(story, { size = "md", image = false } = {}) {
  const read = isReadNow(story);
  return `
    <article class="sec-story sec-${size}${read ? " is-read" : ""}">
      <a class="sec-link" href="${storyHref(story.id)}">
        ${
          image && story.image
            ? `<div class="frame"><img src="${esc(story.image)}" alt="${esc(story.imageAlt || "")}" referrerpolicy="no-referrer"></div>`
            : ""
        }
        ${kicker(story, { withSection: false })}
        <h3>${esc(story.headline)}</h3>
        <p class="sec-summary">${esc(story.summary)}</p>
        <p class="brief-meta">${verificationLine(story)}</p>
      </a>
      ${iconButton("share", story.id)}
    </article>`;
}

function sectionQuestions(label, stories) {
  const items = stories.flatMap((s) => openQuestionsOf(s).map((q) => ({ ...q, story: s }))).slice(0, 6);
  if (!items.length) return "";
  return `
    <section class="sec-module" aria-label="Cuestiones abiertas en ${esc(label)}">
      <h3>Cuestiones abiertas en ${esc(label)}</h3>
      <p class="sec-module-intro">Lo que las fuentes aún no han resuelto o en lo que discrepan.</p>
      <ul class="sec-questions">
        ${items
          .map(
            (q) => `
          <li data-state="${q.state}">
            <span class="sec-q-state">${q.state === "en-disputa" ? "En disputa" : "Abierto"}</span>
            <a href="${storyHref(q.story.id)}">${esc(q.text)}</a>
            <span class="sec-q-story">${esc(q.story.headline)}</span>
          </li>`
          )
          .join("")}
      </ul>
    </section>`;
}

function sectionLatest(items) {
  const latest = [...items]
    .filter((s) => s.updatedAtIso)
    .sort((a, b) => (Date.parse(b.updatedAtIso) || 0) - (Date.parse(a.updatedAtIso) || 0))
    .slice(0, 5);
  if (!latest.length) return "";
  return `
    <section class="sec-module" aria-label="Lo último">
      <h3>Lo último</h3>
      <ol class="sec-latest">
        ${latest
          .map(
            (s) =>
              `<li><time class="tabular" datetime="${esc(s.updatedAtIso)}">${esc(hour(s.updatedAtIso))}</time><a href="${storyHref(
                s.id
              )}">${esc(s.storyUpdateSinceVisit || s.headline)}</a></li>`
          )
          .join("")}
      </ol>
    </section>`;
}

/**
 * Sections («Diario»): on wide screens three columns — more stories (left), the section's lead and
 * the next two (centre), open questions and latest updates (right). One column on narrow screens.
 * Sections are finite too: they close with «Estás al día en …».
 */
function renderSection(label) {
  const d = state.data;
  const stories = sectionStories(label);
  state.listContext.list = label;
  const listedIds = new Set(stories.map((s) => s.id));
  const moreToday = (d.day || []).filter((item) => item.section === label && !listedIds.has(item.id));
  if (!stories.length && !moreToday.length) {
    appRoot.innerHTML = `<div class="empty"><p>Sin historias en ${esc(label)} ahora mismo</p><small>Las secciones se llenan a medida que llegan y se verifican las noticias. <a href="#">Volver a Lo importante</a></small></div>`;
    state.listContext.ids = [];
    return;
  }
  state.listContext.ids = stories.map((s) => s.id);
  const [lead, ...others] = stories;
  const main = others.slice(0, 2);
  const more = others.slice(2);
  const side = sectionQuestions(label, stories) + sectionLatest([...stories, ...moreToday]);
  const classes = ["diario", more.length ? "" : "no-more", side ? "" : "no-side"].filter(Boolean).join(" ");
  const total = stories.length + moreToday.length;

  appRoot.innerHTML = `
    <div class="sec-page">
      <h2 class="sec-head"><span>${esc(label)}</span><span class="tabular">${plural(total, "historia", "historias")} hoy</span></h2>
      ${
        lead
          ? `<div class="${classes}">
              <div class="diario-main">
                ${sectionItem(lead, { size: "lg", image: true })}
                ${main.map((s) => sectionItem(s, { size: "md", image: true })).join("")}
              </div>
              ${more.length ? `<div class="diario-more">${more.map((s) => sectionItem(s, { size: "sm" })).join("")}</div>` : ""}
              ${side ? `<aside class="diario-side">${side}</aside>` : ""}
            </div>`
          : ""
      }
      ${renderDayBlock(moreToday, { title: `Más de ${label} hoy`, intro: "Lo más reciente primero." })}
      <footer class="sec-end">
        <p>Estás al día en ${esc(label)}</p>
        <small>${plural(total, "historia", "historias")} con novedades en las últimas 24 horas · <a href="#">Volver a Lo importante</a></small>
      </footer>
    </div>`;
}

function renderWholeDay() {
  const items = wholeDay();
  state.listContext = { list: "Día", ids: items.map((i) => i.id) };
  state.dayExpanded = true;
  appRoot.innerHTML = items.length
    ? `
      <h2 class="list-title"><span>Todo el día</span><span class="tabular">${plural(items.length, "historia", "historias")}</span></h2>
      <p class="day-intro">Todas las historias con novedades en las últimas 24 horas, de la más reciente a la más antigua.</p>
      <ol class="day-list">${items.map(dayRow).join("")}</ol>`
    : `<div class="empty"><p>Todavía no hay historias hoy</p></div>`;
}

/* --------------------------------------------------------------------------
   Ficha (§4.2) — same shell, same column, pager through the current list
   -------------------------------------------------------------------------- */

function claimGroup(title, key, items) {
  if (!items || !items.length) return "";
  return `
    <div class="claim-group" data-state="${key}">
      <h3>${esc(title)}</h3>
      <ul class="claims">
        ${items
          .map(
            (c) => `
            <li class="claim">
              <p>${esc(c.text)}</p>
              ${c.quote ? `<blockquote><mark>«${esc(c.quote)}»</mark></blockquote>` : ""}
              <div class="claim-proof">${
                c.proofUrl
                  ? `<a href="${esc(c.proofUrl)}" target="_blank" rel="noopener noreferrer">${esc(c.proofLabel)}</a>`
                  : `<span>${esc(c.proofLabel)}</span>`
              }</div>
            </li>`
          )
          .join("")}
      </ul>
    </div>`;
}

function sourcesGroup(title, items) {
  if (!items || !items.length) return "";
  return `
    <h3>${esc(title)}</h3>
    <ul>${items
      .map(
        (s) =>
          `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a><span class="note">${esc(s.detail)}</span></li>`
      )
      .join("")}</ul>`;
}

/** «Anterior / Siguiente» within the list the reader came from, with the position in that list. */
function pager(storyId) {
  let ids = state.listContext.ids.length ? state.listContext.ids : frontStories().map((s) => s.id);
  let listLabel = LIST_LABELS[state.listContext.list] || state.listContext.list;
  // Opened from «El resto del día» (or a related link): page through the whole day instead
  if (!ids.includes(storyId)) {
    ids = wholeDay().map((i) => i.id);
    listLabel = LIST_LABELS.Día;
  }
  const idx = ids.indexOf(storyId);
  if (idx === -1) return "";
  const label = (id) => storyById(id)?.headline || state.data.day?.find((i) => i.id === id)?.headline || "";
  const prevId = ids[idx - 1];
  const nextId = ids[idx + 1];
  const html = `
    <nav class="pager" aria-label="Más historias">
      <p class="pager-pos tabular">Historia ${idx + 1} de ${ids.length} en ${esc(listLabel)}</p>
      ${prevId ? `<a class="prev" href="${storyHref(prevId)}"><small>← Anterior</small><span>${esc(label(prevId))}</span></a>` : ""}
      ${nextId ? `<a class="next" href="${storyHref(nextId)}"><small>Siguiente →</small><span>${esc(label(nextId))}</span></a>` : ""}
    </nav>`;
  return html;
}

function renderStoryNotFound() {
  appRoot.innerHTML = `
    <div class="story-nav"><a class="back" href="${esc(state.lastListHash)}">← ${esc(LIST_LABELS[state.listContext.list] || state.listContext.list)}</a></div>
    <div class="empty"><p>Esta historia ya no está disponible</p><small>Las fichas se conservan tres días. <a href="#">Ir a Lo importante</a></small></div>`;
}

function renderStory(story) {
  document.title = `${story.headline} · cerocero`;
  const seenBefore = state.seenAtStart[story.id];
  const hasUpdate =
    Boolean(seenBefore) &&
    Boolean(story.storyUpdateSinceVisit) &&
    Date.parse(story.updatedAtIso || "") > Date.parse(seenBefore);
  markStorySeen(story.id);
  renderSideSources(story);

  const pagerHtml = pager(story.id);
  const backLabel = LIST_LABELS[state.listContext.list] || state.listContext.list;
  const c = story.claims || {};

  appRoot.innerHTML = `
    <article>
      <div class="story-nav">
        <a class="back" href="${esc(state.lastListHash)}">← ${esc(backLabel)}</a>
        <span class="story-nav-end">
          ${shareMenu(story.id)}
        </span>
      </div>

      ${kicker(story)}
      <h1 class="story-headline">${esc(story.headline)}</h1>
      <p class="standfirst">${esc(story.summary)}</p>
      <p class="byline">
        <strong>Redacción automática a partir de ${plural(story.sourcesCount, "fuente", "fuentes")}</strong><br>
        Publicado ${esc(story.publishedAt)} · Actualizado ${esc(story.updatedAt)} · <a href="#como-se-elabora">Cómo se elabora</a>
      </p>

      ${hasUpdate ? `<p class="update-note"><strong>Desde tu última lectura:</strong> ${esc(story.storyUpdateSinceVisit)}</p>` : ""}

      ${
        story.image
          ? `<figure class="story-figure"><div class="frame"><img src="${esc(story.image)}" alt="${esc(story.imageAlt || "")}" referrerpolicy="no-referrer"></div>
              <figcaption>${esc(story.caption || "")} ${
                story.credit
                  ? `<a href="${esc(story.creditUrl || "#")}" target="_blank" rel="noopener noreferrer">Foto: ${esc(story.credit)}</a>`
                  : ""
              }</figcaption></figure>`
          : ""
      }

      <div class="story-body">${story.body.map((p) => `<p>${esc(p)}</p>`).join("")}</div>
      ${
        story.correction
          ? `<p class="correction"><strong>Corrección de la redacción (${esc(story.correction.time)}):</strong> ${esc(story.correction.text)}</p>`
          : ""
      }

      <section class="block" aria-label="Qué está comprobado">
        <h2>Qué está comprobado</h2>
        ${claimGroup("Confirmado", "confirmado", c.confirmado)}
        ${claimGroup("Según", "segun", c.segun)}
        ${claimGroup("En disputa", "en-disputa", c.enDisputa)}
        ${claimGroup("Abierto", "abierto", c.abierto)}
      </section>

      ${
        story.timeline?.length
          ? `<section class="block" aria-label="Cronología">
              <h2>Cronología</h2>
              <ol class="timeline">${story.timeline
                .map(
                  (t) => `<li><time>${esc(t.time)}</time><div>${t.isCorrection ? "<strong>Corrección · </strong>" : ""}${esc(t.text)}${
                    t.proofUrl
                      ? `<a class="proof" href="${esc(t.proofUrl)}" target="_blank" rel="noopener noreferrer">${esc(t.proof)}</a>`
                      : `<span class="proof">${esc(t.proof)}</span>`
                  }</div></li>`
                )
                .join("")}</ol>
            </section>`
          : ""
      }

      <section class="block sources" aria-label="Fuentes">
        <h2>Fuentes</h2>
        <p class="sources-lead">${plural(story.independentOrigins, "origen independiente", "orígenes independientes")} en ${plural(
          story.sourcesCount,
          "documento publicado",
          "documentos publicados"
        )}.</p>
        ${sourcesGroup("Oficiales", story.sources?.oficiales)}
        ${sourcesGroup("Información propia", story.sources?.propia)}
        ${sourcesGroup("Mismo teletipo", story.sources?.teletipo)}
        ${sourcesGroup("Agregadores", story.sources?.reproducciones)}
      </section>

      ${
        story.related?.length
          ? `<section class="block" aria-label="Relacionado"><h2>Relacionado</h2><ul class="related">${story.related
              .map((r) => (typeof r === "string" ? `<li>${esc(r)}</li>` : `<li><a href="${storyHref(r.id)}">${esc(r.headline)}</a></li>`))
              .join("")}</ul></section>`
          : ""
      }

      ${pagerHtml}
    </article>`;
}

/* --------------------------------------------------------------------------
   Sharing, with icon buttons: nothing is loaded from social networks, the link is all they get.
   - Ficha: copy the link with one click; the arrow beside it opens more ways (title and link,
     the system share sheet where there is one, e-mail).
   - Lists (front page, sections, the whole day): a share icon on every story, outside its link.
     It opens the system share sheet (phones) or copies the link.
   -------------------------------------------------------------------------- */

const ICONS = {
  copy: `<svg class="i-main" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="7" y="7" width="10" height="10.5" rx="2"/><path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6.5a2 2 0 0 0 2 2h2"/></svg>`,
  share: `<svg class="i-main" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 12.5V2.75M6.75 6 10 2.75 13.25 6"/><path d="M7 8.75H5.75A1.75 1.75 0 0 0 4 10.5v5.25c0 .97.78 1.75 1.75 1.75h8.5c.97 0 1.75-.78 1.75-1.75V10.5c0-.97-.78-1.75-1.75-1.75H13"/></svg>`,
  check: `<svg class="i-check" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M4.5 10.5 8.25 14 15.5 6.5"/></svg>`,
  chev: `<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="m5 8 5 5 5-5"/></svg>`,
  link: `<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M8.5 11.5a3 3 0 0 0 4.24 0l2.83-2.83a3 3 0 0 0-4.24-4.24l-.7.7"/><path d="M11.5 8.5a3 3 0 0 0-4.24 0l-2.83 2.83a3 3 0 0 0 4.24 4.24l.7-.7"/></svg>`,
  text: `<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M4 5h12M4 9h12M4 13h8"/></svg>`,
  mail: `<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="3" y="4.5" width="14" height="11" rx="2"/><path d="m3.5 6 6.5 5 6.5-5"/></svg>`,
};

const SHARE_LABELS = { copy: "Copiar enlace", share: "Compartir" };

function iconButton(act, id) {
  const label = SHARE_LABELS[act];
  return `<button type="button" class="ib" data-share-act="${act}" data-story="${esc(id)}" data-tip="${label}" aria-label="${label}">${ICONS[act]}${ICONS.check}</button>`;
}

function shareMenu(id) {
  const canShare = typeof navigator.share === "function";
  const item = (act, icon, label) =>
    `<button type="button" role="menuitem" data-share-act="${act}" data-story="${esc(id)}">${ICONS[icon].replace('class="i-main" ', "")}${label}</button>`;
  return `
    <span class="share-split">
      ${iconButton("copy", id)}<button type="button" class="ib chev" data-share-menu aria-haspopup="menu" aria-expanded="false" aria-label="Más formas de compartir">${ICONS.chev}</button>
      <span class="share-menu" role="menu" hidden>
        ${item("copy", "link", "Copiar enlace")}
        ${item("copy-text", "text", "Copiar titular y enlace")}
        <hr>
        ${canShare ? item("share", "share", "Compartir…") : ""}
        ${item("mail", "mail", "Enviar por correo")}
      </span>
    </span>`;
}

function announce(text) {
  const live = document.getElementById("share-status");
  if (!live) return;
  live.textContent = "";
  // A fresh text node so screen readers repeat the message on every copy
  setTimeout(() => (live.textContent = text), 50);
}

/** piopio-style confirmation: the icon turns into a check and the tooltip says what happened. */
function confirmShare(button, text) {
  button.dataset.tipDefault ??= button.dataset.tip || "";
  button.dataset.tip = text;
  button.classList.add("is-done");
  announce(text);
  clearTimeout(button._shareTimer);
  button._shareTimer = setTimeout(() => {
    button.dataset.tip = button.dataset.tipDefault;
    button.classList.remove("is-done");
  }, 1800);
}

function closeShareMenus() {
  document.querySelectorAll(".share-menu").forEach((m) => (m.hidden = true));
  document.querySelectorAll("[data-share-menu]").forEach((b) => b.setAttribute("aria-expanded", "false"));
}

async function copyText(text, button, done) {
  try {
    await navigator.clipboard.writeText(text);
    confirmShare(button, done);
  } catch {
    window.prompt("Copia el enlace de la historia:", text);
  }
}

async function runShareAction(act, id, trigger) {
  const url = storyShareUrl(id);
  const title = storyById(id)?.headline || document.querySelector(".story-headline")?.textContent || "cerocero";
  // Menu items confirm on the visible copy button
  const button = trigger.closest(".share-split")?.querySelector('.ib[data-share-act="copy"]') || trigger;
  closeShareMenus();
  if (act === "share" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, url });
    } catch (err) {
      if (err && err.name === "AbortError") return; // the reader closed the share sheet
      await copyText(url, button, "Enlace copiado");
    }
    return;
  }
  if (act === "mail") {
    location.href = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${title}\n${url}`)}`;
    return;
  }
  if (act === "copy-text") return copyText(`${title}\n${url}`, button, "Titular y enlace copiados");
  // copy, or share without a system share sheet
  return copyText(url, button, "Enlace copiado");
}

async function showStory(id) {
  const known = storyById(id);
  if (known && !known.isPartial) {
    renderStory(known);
    return;
  }
  appRoot.innerHTML = `<div class="empty"><small>Cargando la historia…</small></div>`;
  sideEl.innerHTML = "";
  const fetched = await fetchStory(id).catch(() => null);
  // The reader may have navigated away while it loaded
  if (state.route.view !== "story" || state.route.storyId !== id) return;
  if (fetched) {
    renderStory(fetched);
    renderHeader();
  } else {
    renderStoryNotFound();
  }
}

// Edition hours below mirror DEFAULT_SCHEDULE (src/schedule.ts): update both if EDITION_HOURS changes
function renderMethod() {
  document.title = "Cómo se elabora · cerocero";
  appRoot.innerHTML = `
    <article class="method">
      <div class="story-nav"><a class="back" href="${esc(state.lastListHash)}">← ${esc(LIST_LABELS[state.listContext.list] || state.listContext.list)}</a></div>
      <h1>Cómo se elabora esta portada</h1>
      <p>Esta portada reúne documentos de organismos oficiales, agencias y medios con distintas líneas editoriales, sin etiquetar su ideología. El sistema separa la extracción de afirmaciones de las reglas que determinan su estado: ninguna afirmación entra sin un fragmento literal verificable en el documento original.</p>

      <h2>Qué historias ves y en qué orden</h2>
      <p><em>Lo importante</em> es una lista corta ordenada por importancia: a cuánta gente afecta, si algo cambia de verdad, cuántos orígenes independientes la cuentan, si hay que hacer algo pronto y cuánto hace de su última novedad. No cuentan los clics ni las redes. Una historia sin novedades va perdiendo peso hasta salir de la lista; una historia contada por un solo medio y sin nada confirmado solo entra si su impacto es alto.</p>
      <p>Lo que ya leíste y no ha cambiado se recoge al final, plegado; si cambia, vuelve a su sitio marcado como <em>Actualizado</em>. Esa memoria solo se guarda en tu dispositivo. Todo lo demás del día está en <em>El resto del día</em>, de lo más reciente a lo más antiguo.</p>

      <h2>Niveles de prueba</h2>
      <table>
        <thead><tr><th>Nivel</th><th>Qué respalda</th><th>Ejemplo</th></tr></thead>
        <tbody>
          <tr><td>A · Primaria competente</td><td>Fuente con autoridad directa sobre el hecho</td><td>BOE, INE, AEMET, Adif sobre su servicio</td></tr>
          <tr><td>B · Información propia</td><td>Medio o agencia que informa de primera mano</td><td>Corresponsalía, documento obtenido por la redacción</td></tr>
          <tr><td>C · Reproducción</td><td>Reescritura de teletipo o fuentes anónimas</td><td>Varios medios reproduciendo un mismo despacho</td></tr>
          <tr><td>D · Sin verificar</td><td>Rumores o cuentas no oficiales</td><td>Solo señal de radar, nunca publicación</td></tr>
        </tbody>
      </table>

      <h2>Regla de titular</h2>
      <p>El titular y el resumen solo afirman lo confirmado por una prueba primaria competente o por dos informaciones propias independientes. Lo que procede de una sola fuente se atribuye; si hay versiones incompatibles, se recogen ambas con enlace al original.</p>

      <h2>Cada cuánto se actualiza</h2>
      <p>Hay tres ediciones al día, a las 7:00, las 15:00 y las 23:00 (hora peninsular). En cada una se consultan todas las fuentes, se agrupan los documentos por acontecimiento, se verifican las afirmaciones y se redactan las fichas. Entre edición y edición, las fuentes rápidas se consultan cada pocos minutos sin usar ningún modelo de lenguaje: lo que traen se guarda para la siguiente edición. Si hay una edición nueva mientras lees, la portada te avisa.</p>

      <h2>Privacidad</h2>
      <p>Sin cuentas, sin cookies y sin analítica. Lo que se guarda en tu dispositivo, qué recibe el servidor y cómo borrarlo está en <a href="#privacidad">Privacidad</a>.</p>
    </article>`;
}

/** Set right after «Borrar mi historial de lectura», so the page can confirm it. */
let readingMemoryCleared = false;

function privacyMemoryBox() {
  const memory = readingMemory();
  let status;
  if (!memory) {
    status = "Tu navegador no deja guardar datos a esta página (por ejemplo, en navegación privada): no recuerda nada de lo que lees.";
  } else if (!memory.seen && !memory.visitIso) {
    status = readingMemoryCleared
      ? "Borrado. Este dispositivo ya no recuerda qué has leído ni cuándo fue tu última visita."
      : "Ahora mismo este dispositivo no recuerda nada de lo que has leído.";
  } else {
    const when = memory.visitIso
      ? new Date(memory.visitIso).toLocaleString("es-ES", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })
      : "";
    status = `Ahora mismo recuerda ${plural(memory.seen, "historia abierta", "historias abiertas")} en los últimos 7 días${
      when ? ` y que tu visita empezó el ${esc(when)}` : ""
    }.`;
  }
  const hasSomething = memory && (memory.seen || memory.visitIso);
  return `
    <div class="privacy-box" role="status" aria-live="polite" tabindex="-1">
      <p class="privacy-box-title">Tu historial de lectura en este dispositivo</p>
      <p class="privacy-box-status">${status}</p>
      ${hasSomething ? `<button type="button" class="privacy-clear" data-clear-reading>Borrar mi historial de lectura</button>` : ""}
      ${
        readingMemoryCleared
          ? `<p class="privacy-box-note">Desde ahora vuelve a recordar lo que abras. Si prefieres que no guarde nada, usa la navegación privada.</p>`
          : ""
      }
    </div>`;
}

/** Privacy page (ROADMAP §2): what stays on the device, what the server and third parties see. */
function renderPrivacy() {
  document.title = "Privacidad · cerocero";
  appRoot.innerHTML = `
    <article class="method privacy">
      <div class="story-nav"><a class="back" href="${esc(state.lastListHash)}">← ${esc(LIST_LABELS[state.listContext.list] || state.listContext.list)}</a></div>
      <h1>Privacidad</h1>
      <p>cerocero se lee sin cuenta. No hay cookies, ni analítica, ni publicidad, y no se crean perfiles de lectores.</p>

      <h2>Qué se guarda en tu dispositivo</h2>
      <p>Para saber qué es nuevo para ti y qué ya has leído, tu navegador guarda dos datos en este dispositivo, en su almacenamiento local:</p>
      <ul>
        <li><strong>La hora de tu última visita.</strong> Sirve para marcar lo <em>Nuevo</em> y lo <em>Actualizado</em>, y para contarte qué ha cambiado desde entonces.</li>
        <li><strong>Qué historias has abierto y cuándo.</strong> Sirve para recoger lo ya leído en «Ya leídas». Cada historia se olvida a los 7 días.</li>
      </ul>
      <p>Lo que pasas de largo en la portada solo cuenta para el contador de pendientes mientras dura la visita, y no se guarda. <strong>Nada de esto se envía al servidor</strong>: solo lo lee esta página, en tu navegador.</p>
      <p>Para que puedas leer sin conexión, el navegador guarda también una copia de la aplicación y de la última edición. Esa copia es igual para todos y no contiene nada sobre ti.</p>

      ${privacyMemoryBox()}

      <h2>Qué recibe el servidor</h2>
      <p>Como en cualquier web, al pedir la edición o una historia el servidor recibe la dirección IP y los datos técnicos de la petición: el navegador y la página que se pide. cerocero no los usa para identificarte ni para seguir lo que lees. El proveedor de alojamiento (hoy, Cloudflare) puede conservar registros técnicos por seguridad y para el funcionamiento del servicio.</p>

      <h2>Qué ven otros</h2>
      <ul>
        <li><strong>Tipografías.</strong> Se sirven desde cerocero, no desde Google Fonts ni otro servicio externo.</li>
        <li><strong>Fotos.</strong> Las fotos de las historias se cargan desde la web del medio que las publicó. Ese medio recibe tu dirección IP, como si visitaras su web, pero no sabe desde qué página de cerocero llegas.</li>
        <li><strong>Enlaces a las fuentes.</strong> Solo visitas la web del medio u organismo si pulsas el enlace, y tampoco se le dice que vienes de cerocero.</li>
        <li><strong>Compartir.</strong> No se carga nada de las redes sociales. Los botones copian el enlace o abren el menú de compartir de tu dispositivo.</li>
      </ul>

      <h2>Cómo borrarlo todo</h2>
      <p>El botón de arriba borra tu historial de lectura. Para quitar también la copia sin conexión, borra los datos de este sitio desde la configuración de tu navegador. Si prefieres que no se guarde nada, usa la navegación privada: cerocero funciona igual, solo que no recuerda lo que has leído.</p>
    </article>`;
}

/* --------------------------------------------------------------------------
   Routing — hash based: shareable links, «atrás» works, list scroll is kept
   -------------------------------------------------------------------------- */

function parseRoute(hash) {
  const path = decodeURIComponent((hash || "").replace(/^#\/?/, ""));
  if (path.startsWith("historia/")) return { view: "story", list: state.listContext.list, storyId: path.slice(9) };
  if (path.startsWith("story/")) return { view: "story", list: state.listContext.list, storyId: path.slice(6) };
  if (path.startsWith("seccion/")) return { view: "list", list: SECTION_BY_SLUG[path.slice(8)] || "Portada", storyId: null };
  if (path === "dia") return { view: "list", list: "Día", storyId: null };
  if (path === "como-se-elabora") return { view: "method", list: state.listContext.list, storyId: null };
  if (path === "privacidad") return { view: "privacy", list: state.listContext.list, storyId: null };
  return { view: "list", list: "Portada", storyId: null };
}

function render({ restoreScroll = false } = {}) {
  if (!state.data) return;
  const r = state.route;
  // Sections use the full width on desktop («Diario»); everything else keeps the reading column
  document.body.dataset.layout =
    r.view === "list" && r.list !== "Portada" && r.list !== "Día" ? "section" : "column";
  if (r.view !== "story") renderSideDefault();
  if (r.view === "story") {
    showStory(r.storyId);
  } else if (r.view === "method") {
    renderMethod();
  } else if (r.view === "privacy") {
    renderPrivacy();
  } else {
    document.title = r.list === "Portada" ? "cerocero · Actualidad verificada" : `${LIST_LABELS[r.list] || r.list} · cerocero`;
    if (r.list === "Portada") renderFront();
    else if (r.list === "Día") renderWholeDay();
    else renderSection(r.list);
  }
  renderHeader();
  if (restoreScroll) {
    const saved = r.view === "list" ? state.scrollByHash[state.currentHash] : 0;
    window.scrollTo({ top: saved || 0, behavior: "instant" });
  }
}

function onRouteChange() {
  // Remember where the reader was in the list they are leaving
  if (state.route.view === "list") state.scrollByHash[state.currentHash] = window.scrollY;

  state.currentHash = location.hash || "#";
  state.route = parseRoute(location.hash);
  readingMemoryCleared = false;
  if (state.route.view === "list") {
    state.lastListHash = state.currentHash;
    if (state.route.list !== "Día") state.dayExpanded = false;
    if (state.pending) applyPending();
  }
  render({ restoreScroll: true });
  appRoot.focus({ preventScroll: true });
}

window.addEventListener("hashchange", onRouteChange);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeShareMenus();
});

document.addEventListener("click", (event) => {
  const menuBtn = event.target.closest("[data-share-menu]");
  if (menuBtn) {
    const menu = menuBtn.parentElement.querySelector(".share-menu");
    const open = menu.hidden;
    closeShareMenus();
    menu.hidden = !open;
    menuBtn.setAttribute("aria-expanded", String(open));
    if (open) menu.querySelector("button")?.focus();
    return;
  }
  const shareBtn = event.target.closest("[data-share-act]");
  if (shareBtn) {
    runShareAction(shareBtn.dataset.shareAct, shareBtn.dataset.story, shareBtn);
    return;
  }
  if (!event.target.closest(".share-menu")) closeShareMenus();
  if (event.target.closest("[data-clear-reading]")) {
    clearReadingMemory();
    readingMemoryCleared = true;
    render();
    // The button is gone: keep focus on the box that confirms it
    document.querySelector(".privacy-box")?.focus({ preventScroll: true });
    return;
  }
  if (event.target.closest("[data-dismiss-legend]")) {
    state.legendDismissed = true;
    renderSideDefault();
    return;
  }
  if (event.target.closest("[data-expand-day]")) {
    state.dayExpanded = true;
    const y = window.scrollY;
    render();
    window.scrollTo({ top: y, behavior: "instant" });
  }
  if (event.target.closest("[data-apply-edition]") && state.pending) {
    applyPending();
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
});

let readingFrame = 0;
window.addEventListener(
  "scroll",
  () => {
    headerEl.classList.toggle("is-scrolled", window.scrollY > 8);
    if (window.scrollY > 0) state.frontScrolled = true;
    if (!readingFrame) {
      readingFrame = requestAnimationFrame(() => {
        readingFrame = 0;
        trackFrontReading();
      });
    }
  },
  { passive: true }
);

/* --------------------------------------------------------------------------
   Living edition: polling, update bar, offline
   -------------------------------------------------------------------------- */

async function fetchEdition() {
  const res = await fetch("/api/edition", { cache: "no-cache", headers: { Accept: "application/json" } });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function applyPending() {
  state.data = state.pending;
  state.pending = null;
  state.storyCache = {}; // stories may have changed in the new edition
  updateBarEl.hidden = true;
  updateBarEl.innerHTML = "";
}

function showUpdateBar(next) {
  const since = Date.parse(state.data.publishedAtIso);
  const all = [...next.featured, ...next.compact.map((c) => next.storiesById?.[c.id]).filter(Boolean), ...(next.day || [])];
  const changed = all.filter((s) => Date.parse(s.updatedAtIso || "") > since).length;
  updateBarEl.innerHTML = `
    <span class="tabular">Nueva edición de las ${esc(next.editionTime)}${
      changed ? ` · ${plural(changed, "historia con novedades", "historias con novedades")}` : ""
    }</span>
    <button type="button" data-apply-edition>Ver ahora</button>`;
  updateBarEl.hidden = false;
}

async function checkForNewEdition() {
  if (!state.data) return;
  try {
    const next = await fetchEdition();
    if (state.offline) {
      state.offline = false;
      renderHeader();
    }
    if (next.editionId === state.data.editionId) return;
    const quiet =
      document.visibilityState === "visible" &&
      state.route.view === "list" &&
      window.scrollY <= AUTO_APPLY_MAX_SCROLL &&
      !document.querySelector("details[open]");
    state.pending = next;
    if (quiet) {
      applyPending();
      render();
    } else {
      showUpdateBar(next);
    }
  } catch {
    if (!state.offline) {
      state.offline = true;
      renderHeader();
    }
  }
}

setInterval(() => {
  if (document.visibilityState === "visible") checkForNewEdition();
}, POLL_INTERVAL_MS);
setInterval(renderHeader, CLOCK_INTERVAL_MS);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") checkForNewEdition();
});
window.addEventListener("online", checkForNewEdition);
window.addEventListener("offline", () => {
  state.offline = true;
  renderHeader();
});

/* --------------------------------------------------------------------------
   Bootstrap
   -------------------------------------------------------------------------- */

function renderLoadError(noEditionYet) {
  appRoot.innerHTML = `
    <div class="empty">
      <p>${noEditionYet ? "Todavía no hay ninguna edición publicada" : "No se pudo cargar la edición actual"}</p>
      <small>${
        noEditionYet
          ? "La primera edición se publicará en cuanto se completen la recogida y la verificación de fuentes."
          : "Comprueba tu conexión e inténtalo de nuevo en unos minutos."
      }</small>
    </div>`;
  setFreshness(noEditionYet ? "Preparando la primera edición" : "Sin conexión");
  renderReading();
  sideEl.innerHTML = "";
}

let visitContextComputed = false;

/** Opened through a shared link without its hand-off script (offline copy): use the hash route. */
function adoptSharePath() {
  const match = location.pathname.match(/^\/historia\/([^/]+)\/?$/);
  if (match && !location.hash) history.replaceState(null, "", `/#historia/${match[1]}`);
}

async function bootstrap() {
  adoptSharePath();
  if (!visitContextComputed) {
    computeVisitContext();
    visitContextComputed = true;
  }
  state.currentHash = location.hash || "#";
  state.route = parseRoute(location.hash);
  if (state.route.view === "list") state.lastListHash = state.currentHash;

  try {
    state.data = await fetchEdition();
  } catch (err) {
    renderLoadError(err && err.status === 503);
    setTimeout(bootstrap, err && err.status === 503 ? 60 * 1000 : 30 * 1000);
    return;
  }
  // Deep link to a story: the pager follows «Lo importante»
  if (state.route.view !== "list") state.listContext.ids = frontStories().map((s) => s.id);
  render();
}

if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

bootstrap();

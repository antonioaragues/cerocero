const VISIT_KEY = "portada:lastVisitIso";
const STORY_SEEN_KEY = "portada:storySeenMap";

/** How often an open page checks for a new edition (the API answers 304 when nothing changed). */
const POLL_INTERVAL_MS = 2 * 60 * 1000;
/** Refresh the relative «hace N min» labels. */
const CLOCK_INTERVAL_MS = 30 * 1000;
/** Apply a new edition silently only when the reader is at the top of a list, never mid-read. */
const AUTO_APPLY_MAX_SCROLL = 160;

const SECTION_BY_SLUG = {
  nacional: "Nacional",
  internacional: "Internacional",
  economia: "Economía",
  tecnologia: "Tecnología",
  ciencia: "Ciencia",
  cultura: "Cultura",
};
const SLUG_BY_SECTION = Object.fromEntries(Object.entries(SECTION_BY_SLUG).map(([slug, label]) => [label, slug]));

const state = {
  data: null,
  pending: null,
  offline: false,
  route: { view: "front", section: "Portada", storyId: null },
  lastListHash: "#",
  visitMode: "first", // "first" | "recent" | "long" — computed strictly from localStorage
  previousVisitIso: null,
  storySeenBeforeSession: {},
};

const appRoot = document.getElementById("app-root");
const headerEl = document.getElementById("site-header");
const datelineEl = document.getElementById("edition-dateline");
const sourcesCountEl = document.getElementById("edition-sources-count");
const mobileTimeEl = document.getElementById("mobile-edition-time");
const updateBarEl = document.getElementById("edition-update-bar");
const sectionTabs = document.querySelectorAll(".section-tab");

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatHourEs(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
}

function formatAgo(isoString) {
  const ms = Date.now() - Date.parse(isoString);
  if (Number.isNaN(ms)) return "";
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 1) return "ahora mismo";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "hace 1 día" : `hace ${days} días`;
}

function storyHref(id) {
  return `#historia/${encodeURIComponent(id)}`;
}

function sectionHref(label) {
  const slug = SLUG_BY_SECTION[label];
  return slug ? `#seccion/${slug}` : "#";
}

/* --------------------------------------------------------------------------
   Reader memory (localStorage only, no account — §4.1)
   -------------------------------------------------------------------------- */

function getStorySeenMap() {
  try {
    return JSON.parse(localStorage.getItem(STORY_SEEN_KEY) || "{}");
  } catch {
    return {};
  }
}

function markStorySeen(storyId) {
  try {
    const map = getStorySeenMap();
    map[storyId] = new Date().toISOString();
    // Keep the map small: forget stories not seen for a week
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const [id, iso] of Object.entries(map)) {
      if (Date.parse(iso) < weekAgo) delete map[id];
    }
    localStorage.setItem(STORY_SEEN_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors in private browsing mode
  }
}

function computeVisitContext() {
  state.storySeenBeforeSession = getStorySeenMap();

  try {
    const previousIso = localStorage.getItem(VISIT_KEY);
    localStorage.setItem(VISIT_KEY, new Date().toISOString());

    const prevMs = previousIso ? Date.parse(previousIso) : Number.NaN;
    if (!previousIso || Number.isNaN(prevMs)) {
      state.visitMode = "first";
      state.previousVisitIso = null;
      return;
    }

    state.previousVisitIso = previousIso;
    state.visitMode = (Date.now() - prevMs) / (1000 * 60 * 60) > 48 ? "long" : "recent";
  } catch {
    state.visitMode = "first";
    state.previousVisitIso = null;
  }
}

function getRelevantRecentChanges() {
  const data = state.data;
  if (!data || state.visitMode !== "recent" || !state.previousVisitIso) return [];
  const prevMs = Date.parse(state.previousVisitIso);

  // Strictly the substantial updates newer than the reader's last visit
  return (data.sinceLastVisit?.recentChanges || [])
    .filter((item) => {
      if (!item.occurredAtIso) return false;
      const itemMs = Date.parse(item.occurredAtIso);
      return !Number.isNaN(itemMs) && itemMs > prevMs;
    })
    .slice(0, 4);
}

function hasVisibleSinceVisit() {
  if (state.route.view !== "front" || state.route.section !== "Portada") return false;
  if (state.visitMode === "long") return Boolean(state.data?.sinceLastVisit?.longGapSummary);
  if (state.visitMode === "recent") return getRelevantRecentChanges().length > 0;
  return false;
}

/* --------------------------------------------------------------------------
   Data access
   -------------------------------------------------------------------------- */

function findStoryById(id) {
  const data = state.data;
  if (!data || !id) return null;
  return data.featured.find((item) => item.id === id) || (data.storiesById && data.storiesById[id]) || null;
}

function toCompact(story) {
  return { id: story.id, section: story.section, headline: story.headline, meta: story.meta, isLive: story.isLive };
}

/** Each section has its own list ordered by importance (§4.1); older snapshots fall back to filtering. */
function getSectionLists(label) {
  const data = state.data;
  const ids = data.sections && data.sections[label];
  if (Array.isArray(ids) && data.storiesById) {
    const stories = ids.map((id) => data.storiesById[id]).filter(Boolean);
    const featured = stories.slice(0, Math.min(3, stories.length));
    return { featured, compact: stories.slice(featured.length).map(toCompact) };
  }
  return {
    featured: data.featured.filter((story) => story.section === label),
    compact: data.compact.filter((item) => item.section === label),
  };
}

function metaLine(item) {
  const live = item.isLive ? `<span class="live-tag">En directo</span><span aria-hidden="true"> · </span>` : "";
  return `${live}${escapeHtml(item.meta)}`;
}

/* --------------------------------------------------------------------------
   Header: dateline, freshness and section tabs
   -------------------------------------------------------------------------- */

function renderDateline() {
  const data = state.data;
  if (!data) return;
  const ago = formatAgo(data.publishedAtIso);
  const demo = data.isDemoData ? " · Datos de demostración" : "";
  const offline = state.offline ? " · Sin conexión" : "";
  if (datelineEl) {
    datelineEl.textContent = `${data.editionDate} · Edición de las ${data.editionTime}${ago ? ` (${ago})` : ""}${demo}${offline}`;
  }
  if (sourcesCountEl) {
    sourcesCountEl.textContent = `${data.totalSources} fuentes activas`;
  }
  if (mobileTimeEl) {
    mobileTimeEl.textContent = `Edición ${data.editionTime}${state.offline ? " · sin conexión" : ""}`;
  }
}

function setActiveTabs() {
  sectionTabs.forEach((tab) => {
    const isSelected = state.route.view === "front" && tab.dataset.section === state.route.section;
    tab.setAttribute("aria-selected", String(isSelected));
    // On narrow screens the section bar scrolls: keep the active tab visible
    if (isSelected) tab.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
}

/* --------------------------------------------------------------------------
   Front page & sections (§4.1)
   -------------------------------------------------------------------------- */

function renderAlertsRibbon() {
  const data = state.data;
  const section = state.route.section;
  if (!data.alerts || !data.alerts.length || (section !== "Portada" && section !== "Nacional")) {
    return "";
  }

  const items = data.alerts
    .map(
      (alert) => `
        <a class="alert-inline-link" href="${storyHref(alert.storyId)}">
          ${escapeHtml(alert.shortTitle || alert.title)}
          <span class="alert-inline-source tabular">(${escapeHtml(alert.shortSource || alert.meta)})</span>
        </a>
      `
    )
    .join("");

  return `
    <section class="alerts-ribbon" aria-label="Avisos de utilidad inmediata">
      <span class="alerts-ribbon-label">Avisos</span>
      <div class="alerts-ribbon-items">${items}</div>
    </section>
  `;
}

function renderSinceVisitInner() {
  const data = state.data;
  if (state.visitMode === "long") {
    return `<p class="rail-long-summary">${escapeHtml(data.sinceLastVisit.longGapSummary)}</p>`;
  }

  return `
    <ul class="rail-updates-list">
      ${getRelevantRecentChanges()
        .map(
          (item) => `
            <li>
              <a class="rail-update-link" href="${storyHref(item.storyId)}">
                ${item.headline ? `<span class="rail-update-topic">${escapeHtml(item.headline)}</span> ` : ""}${escapeHtml(item.text)}
              </a>
            </li>
          `
        )
        .join("")}
    </ul>
  `;
}

function renderMobileSinceVisit() {
  if (!hasVisibleSinceVisit()) return "";
  const changes = getRelevantRecentChanges();
  const sinceHour = state.previousVisitIso ? formatHourEs(state.previousVisitIso) : "";

  const summaryLabel =
    state.visitMode === "long"
      ? state.data.sinceLastVisit.longGapLabel || "Resumen reciente"
      : `${changes.length} ${changes.length === 1 ? "novedad" : "novedades"}${sinceHour ? ` desde las ${sinceHour}` : ""}`;

  return `
    <details class="mobile-since-visit">
      <summary>
        <span><span class="mobile-since-title">Desde tu última visita</span> · ${escapeHtml(summaryLabel)}</span>
        <span aria-hidden="true">▾</span>
      </summary>
      <div class="mobile-since-body">${renderSinceVisitInner()}</div>
    </details>
  `;
}

function renderDesktopRailSinceVisit() {
  if (!hasVisibleSinceVisit()) return "";

  const sinceHour = state.previousVisitIso ? formatHourEs(state.previousVisitIso) : "";
  const timeLabel =
    state.visitMode === "long"
      ? state.data.sinceLastVisit.longGapLabel || "Últimos días"
      : sinceHour
        ? `Desde las ${sinceHour}`
        : state.data.sinceLastVisit.recentLabel;

  return `
    <section class="rail-since-visit" aria-label="Desde tu última visita">
      <div class="rail-heading-row">
        <h2>Desde tu última visita</h2>
        <span class="rail-time tabular">${escapeHtml(timeLabel)}</span>
      </div>
      ${renderSinceVisitInner()}
    </section>
  `;
}

function renderRailStory(story, includeImage) {
  return `
    <article class="rail-story">
      <a class="editorial-card-link" href="${storyHref(story.id)}">
        ${
          includeImage && story.image
            ? `
              <div class="media-frame-4x3">
                <img src="${escapeHtml(story.image)}" alt="${escapeHtml(story.imageAlt || story.headline)}" width="360" height="270" loading="lazy" referrerpolicy="no-referrer" />
              </div>
            `
            : ""
        }
        <h2 class="story-headline">${escapeHtml(story.headline)}</h2>
        <p class="story-summary">${escapeHtml(story.summary)}</p>
        <p class="story-meta tabular">${metaLine(story)}</p>
      </a>
    </article>
  `;
}

function renderSpotlight(story, label) {
  return `
    <section class="band-full-spotlight" aria-label="${escapeHtml(label)}">
      <a class="spotlight-link" href="${storyHref(story.id)}">
        <h2 class="story-headline">${escapeHtml(story.headline)}</h2>
        <div>
          <p class="story-summary">${escapeHtml(story.summary)}</p>
          <p class="story-meta tabular">${metaLine(story)}</p>
        </div>
      </a>
    </section>
  `;
}

function renderEmptyList(label) {
  appRoot.innerHTML = `
    <main class="broadsheet">
      ${renderAlertsRibbon()}
      <section class="edition-end edition-end-flat">
        <p class="edition-end-title">Sin historias en ${escapeHtml(label)} en esta edición</p>
        <p class="edition-end-copy">No hay acontecimientos activos por encima del umbral de importancia en esta sección.</p>
      </section>
    </main>
  `;
}

function renderFrontPage() {
  const data = state.data;
  const label = state.route.section;
  const { featured, compact } =
    label === "Portada" ? { featured: data.featured, compact: data.compact } : getSectionLists(label);

  if (!featured.length && !compact.length) {
    renderEmptyList(label);
    return;
  }

  const lead = featured[0];
  const remaining = featured.slice(1);
  const showingSinceVisit = hasVisibleSinceVisit();

  const railCount = showingSinceVisit ? Math.min(1, remaining.length) : Math.min(2, remaining.length);
  const railStories = remaining.slice(0, railCount);
  const afterOpener = remaining.slice(railCount);

  const noPhotoIndex = afterOpener.findIndex((s) => !s.image);
  let spotlightStory = null;
  const twoColStories = [];
  afterOpener.forEach((story, idx) => {
    if (idx === noPhotoIndex && !spotlightStory) spotlightStory = story;
    else twoColStories.push(story);
  });

  const openerHtml = lead
    ? `
      <section class="band-opener" aria-label="Apertura de ${escapeHtml(label)}">
        <article class="opener-lead">
          <a class="lead-story-link" href="${storyHref(lead.id)}">
            <h1 class="lead-headline">${escapeHtml(lead.headline)}</h1>
            <p class="lead-summary">${escapeHtml(lead.summary)}</p>
            <p class="story-meta tabular">${metaLine(lead)}</p>
            ${
              lead.image
                ? `
                  <figure class="lead-figure">
                    <div class="media-frame-16x9">
                      <img src="${escapeHtml(lead.image)}" alt="${escapeHtml(lead.imageAlt || lead.headline)}" width="740" height="416" referrerpolicy="no-referrer" />
                    </div>
                    <figcaption class="figure-caption">
                      <span>${escapeHtml(lead.caption || "")}</span>
                      ${lead.credit ? `<span class="figure-credit">Foto: ${escapeHtml(lead.credit)}</span>` : ""}
                    </figcaption>
                  </figure>
                `
                : ""
            }
            ${lead.whyHere ? `<p class="lead-why">${escapeHtml(lead.whyHere)}</p>` : ""}
          </a>
        </article>

        <div class="opener-rail">
          ${renderDesktopRailSinceVisit()}
          ${railStories.map((story, idx) => renderRailStory(story, showingSinceVisit ? true : idx === 0)).join("")}
        </div>
      </section>
    `
    : "";

  let spreadsHtml = "";
  for (let i = 0; i < twoColStories.length; i += 2) {
    const pair = twoColStories.slice(i, i + 2);
    if (pair.length === 2) {
      spreadsHtml += `
        <section class="band-two-col" aria-label="Más destacadas">
          ${pair
            .map(
              (story) => `
                <article class="two-col-item">
                  <a class="editorial-card-link two-col-layout ${story.image ? "" : "no-image"}" href="${storyHref(story.id)}">
                    <div>
                      <h2 class="story-headline">${escapeHtml(story.headline)}</h2>
                      <p class="story-summary">${escapeHtml(story.summary)}</p>
                      <p class="story-meta tabular">${metaLine(story)}</p>
                    </div>
                    ${
                      story.image
                        ? `
                          <div class="media-frame-4x3">
                            <img src="${escapeHtml(story.image)}" alt="${escapeHtml(story.imageAlt || story.headline)}" width="184" height="138" loading="lazy" referrerpolicy="no-referrer" />
                          </div>
                        `
                        : ""
                    }
                  </a>
                </article>
              `
            )
            .join("")}
        </section>
      `;
    } else if (pair[0]) {
      spreadsHtml += renderSpotlight(pair[0], "Destacada");
    }
  }

  const spotlightHtml = spotlightStory ? renderSpotlight(spotlightStory, "Enfoque sin fotografía") : "";

  const compactTitle = label === "Portada" ? "También hoy" : `Más en ${label}`;
  const compactHtml = compact.length
    ? `
      <section class="band-compact" aria-label="${escapeHtml(compactTitle)}">
        <div class="compact-header">
          <h2>${escapeHtml(compactTitle)}</h2>
          <span class="compact-count tabular">${compact.length} ${compact.length === 1 ? "historia" : "historias"}</span>
        </div>
        <ul class="compact-grid">
          ${compact
            .map(
              (item) => `
                <li class="compact-item">
                  <a class="compact-link" href="${storyHref(item.id)}">
                    <span class="compact-headline">${escapeHtml(item.headline)}</span>
                    <span class="compact-meta tabular">${metaLine(item)}</span>
                  </a>
                </li>
              `
            )
            .join("")}
        </ul>
      </section>
    `
    : "";

  const totalShown = featured.length + compact.length;

  appRoot.innerHTML = `
    <main class="broadsheet">
      ${renderAlertsRibbon()}
      ${renderMobileSinceVisit()}
      ${openerHtml}
      ${spreadsHtml}
      ${spotlightHtml}
      ${compactHtml}

      <footer class="edition-end">
        <div class="edition-end-rule" aria-hidden="true"></div>
        <p class="edition-end-title">Estás al día</p>
        <p class="edition-end-copy tabular">
          Edición de las ${escapeHtml(data.editionTime)} · ${totalShown} ${totalShown === 1 ? "historia seleccionada" : "historias seleccionadas"} de ${data.totalSources} fuentes ·
          <a href="#como-se-elabora">Cómo se elabora</a>
        </p>
        <p class="edition-end-copy edition-end-next tabular">La portada se actualiza sola mientras la tienes abierta.</p>
      </footer>
    </main>
  `;

  attachImageErrorGuards();
}

function attachImageErrorGuards() {
  appRoot.querySelectorAll("img").forEach((img) => {
    img.addEventListener(
      "error",
      () => {
        const figure = img.closest("figure");
        if (figure) {
          figure.remove();
          return;
        }
        const frame = img.closest(".media-frame-4x3, .media-frame-16x9");
        if (frame) {
          const layout = frame.closest(".two-col-layout");
          frame.remove();
          if (layout) layout.classList.add("no-image");
        }
      },
      { once: true }
    );
  });
}

/* --------------------------------------------------------------------------
   Ficha de acontecimiento (§4.2)
   -------------------------------------------------------------------------- */

function renderClaimGroup(title, stateKey, items) {
  if (!items || !items.length) return "";
  return `
    <div class="claim-group">
      <h3 class="claim-group-title" data-state="${stateKey}">${escapeHtml(title)}</h3>
      <ul class="claim-list">
        ${items
          .map(
            (claim) => `
              <li class="claim-item">
                <p class="claim-text">${escapeHtml(claim.text)}</p>
                <div class="claim-proof">
                  <a href="${escapeHtml(claim.proofUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(claim.proofLabel)}</a>
                </div>
                ${
                  claim.quote
                    ? `
                      <details class="quote-details">
                        <summary>Ver fragmento verificado</summary>
                        <blockquote class="quote-excerpt">«${escapeHtml(claim.quote)}»</blockquote>
                      </details>
                    `
                    : ""
                }
              </li>
            `
          )
          .join("")}
      </ul>
    </div>
  `;
}

function renderSourcesGroup(title, items) {
  if (!items || !items.length) return "";
  return `
    <div class="sources-group">
      <h3>${escapeHtml(title)}</h3>
      <ul class="sources-list">
        ${items
          .map(
            (src) => `
              <li>
                <a href="${escapeHtml(src.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.name)}</a>
                <span class="source-origin-note">${escapeHtml(src.detail)}</span>
              </li>
            `
          )
          .join("")}
      </ul>
    </div>
  `;
}

function renderBackBar(extra = "") {
  return `
    <div class="back-bar">
      <a class="back-link" href="${escapeHtml(state.lastListHash || "#")}">← Volver</a>
      ${extra}
    </div>
  `;
}

function renderStoryNotFound() {
  appRoot.innerHTML = `
    <main class="article-shell">
      ${renderBackBar()}
      <section class="edition-end edition-end-flat">
        <p class="edition-end-title">Esta historia ya no está en la edición actual</p>
        <p class="edition-end-copy">Las fichas salen de la portada cuando dejan de tener novedades. <a href="#">Ir a la portada</a></p>
      </section>
    </main>
  `;
}

function renderRelated(related) {
  if (!related || !related.length) return "";
  const items = related
    .map((item) => {
      const id = typeof item === "string" ? null : item.id;
      const headline = typeof item === "string" ? item : item.headline;
      return id && findStoryById(id)
        ? `<li><a href="${storyHref(id)}">${escapeHtml(headline)}</a></li>`
        : `<li>${escapeHtml(headline)}</li>`;
    })
    .join("");
  return `
    <section class="article-subblock" aria-label="Relacionado con">
      <h2>Relacionado con</h2>
      <ul class="related-list">${items}</ul>
    </section>
  `;
}

function renderArticlePage() {
  const story = findStoryById(state.route.storyId);
  if (!story) {
    document.title = "Portada · Actualidad verificada";
    renderStoryNotFound();
    return;
  }
  document.title = `${story.headline} · Portada`;

  const previouslySeenIso = state.storySeenBeforeSession[story.id];
  const hasNewStoryUpdate =
    Boolean(previouslySeenIso) &&
    Boolean(story.storyUpdateSinceVisit) &&
    (!story.updatedAtIso || Date.parse(story.updatedAtIso) > Date.parse(previouslySeenIso));

  markStorySeen(story.id);

  const updateHtml = hasNewStoryUpdate
    ? `
      <div class="article-update-note">
        <strong>Desde tu última visita:</strong>
        ${escapeHtml(story.storyUpdateSinceVisit)}
      </div>
    `
    : "";

  const figureHtml = story.image
    ? `
      <figure class="article-figure">
        <div class="media-frame-16x9">
          <img src="${escapeHtml(story.image)}" alt="${escapeHtml(story.imageAlt || story.headline)}" width="740" height="416" referrerpolicy="no-referrer" />
        </div>
        <figcaption class="figure-caption">
          <span>${escapeHtml(story.caption || "")}</span>
          ${
            story.credit
              ? `<a href="${escapeHtml(story.creditUrl || "#")}" target="_blank" rel="noopener noreferrer" class="figure-credit">Foto: ${escapeHtml(story.credit)}</a>`
              : ""
          }
        </figcaption>
      </figure>
    `
    : "";

  const bodyHtml = story.body.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("");

  const correctionHtml = story.correction
    ? `
      <div class="correction-note">
        <strong class="tabular">Corrección de la redacción (${escapeHtml(story.correction.time)})</strong>
        ${escapeHtml(story.correction.text)}
      </div>
    `
    : "";

  const timelineHtml = story.timeline
    .map(
      (ev) => `
        <li class="timeline-item">
          <span class="timeline-time tabular">${escapeHtml(ev.time)}</span>
          <div class="timeline-content">
            ${ev.isCorrection ? '<span class="timeline-correction-tag">Corrección · </span>' : ""}
            ${escapeHtml(ev.text)}
            ${
              ev.proofUrl
                ? `<a class="timeline-proof" href="${escapeHtml(ev.proofUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(ev.proof)}</a>`
                : `<span class="timeline-proof">${escapeHtml(ev.proof)}</span>`
            }
          </div>
        </li>
      `
    )
    .join("");

  const liveNote = story.isLive
    ? `<span class="live-tag">En directo</span><span aria-hidden="true"> · </span>`
    : "";

  appRoot.innerHTML = `
    <main class="article-shell">
      ${renderBackBar(`<span>·</span><a class="back-section" href="${sectionHref(story.section)}">${escapeHtml(story.section)}</a>`)}

      <header class="article-header-full">
        <h1 class="article-headline">${escapeHtml(story.headline)}</h1>
        <div class="article-header-bottom">
          <p class="article-standfirst">${escapeHtml(story.summary)}</p>
          <div class="article-byline tabular">
            <strong>Redacción automática a partir de ${story.sourcesCount} ${story.sourcesCount === 1 ? "fuente" : "fuentes"}</strong>
            <span>${liveNote}Publicado ${escapeHtml(story.publishedAt)} · Actualizado ${escapeHtml(story.updatedAt)}</span>
            <a href="#como-se-elabora">Cómo se elabora</a>
          </div>
        </div>
      </header>

      <div class="article-grid">
        <article class="article-main">
          ${updateHtml}
          ${figureHtml}

          <div class="article-body">${bodyHtml}</div>
          ${correctionHtml}

          <section class="article-subblock" aria-label="Cronología">
            <h2>Cronología</h2>
            <ol class="timeline-list">${timelineHtml}</ol>
          </section>

          <section class="article-subblock" aria-label="Fuentes consultadas">
            <h2>Fuentes</h2>
            <p class="sources-lead tabular">
              ${story.independentOrigins} ${story.independentOrigins === 1 ? "origen independiente" : "orígenes independientes"} en ${story.sourcesCount} ${story.sourcesCount === 1 ? "documento publicado" : "documentos publicados"}.
            </p>
            ${renderSourcesGroup("Oficiales", story.sources.oficiales)}
            ${renderSourcesGroup("Información propia", story.sources.propia)}
            ${renderSourcesGroup("Mismo teletipo", story.sources.teletipo)}
          </section>

          ${renderRelated(story.related)}
        </article>

        <aside class="verification-rail" aria-label="Qué está comprobado">
          <h2>Qué está comprobado</h2>
          ${renderClaimGroup("Confirmado", "confirmado", story.claims.confirmado)}
          ${renderClaimGroup("Según", "segun", story.claims.segun)}
          ${renderClaimGroup("En disputa", "en-disputa", story.claims.enDisputa)}
          ${renderClaimGroup("Abierto", "abierto", story.claims.abierto)}
        </aside>
      </div>
    </main>
  `;

  attachImageErrorGuards();
}

function renderMethodPage() {
  document.title = "Cómo se elabora · Portada";
  appRoot.innerHTML = `
    <main class="method-shell">
      ${renderBackBar()}

      <h1>Cómo se elabora esta portada</h1>
      <p>
        Esta portada reúne documentos de organismos oficiales, agencias y medios con distintas líneas editoriales sin etiquetar su ideología. El sistema separa la extracción de afirmaciones de las reglas que determinan su estado: ninguna afirmación entra en portada sin un fragmento literal verificable en el documento original.
      </p>

      <h2>Niveles de prueba</h2>
      <table class="method-table">
        <thead>
          <tr>
            <th>Nivel</th>
            <th>Qué respalda</th>
            <th>Ejemplo</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>A · Primaria competente</td>
            <td>Fuente con autoridad directa sobre el hecho concreto</td>
            <td>BOE, Congreso, INE, AEMET, Adif sobre su servicio</td>
          </tr>
          <tr>
            <td>B · Información propia</td>
            <td>Medio o agencia que informa de primera mano</td>
            <td>Corresponsalía, documento obtenido por la redacción</td>
          </tr>
          <tr>
            <td>C · Reproducción</td>
            <td>Reescritura de teletipo o cita de fuentes anónimas</td>
            <td>Múltiples medios reproduciendo un mismo despacho</td>
          </tr>
          <tr>
            <td>D · Sin verificar</td>
            <td>Rumores o cuentas no oficiales</td>
            <td>Solo señal de radar temprano, nunca publicación directa</td>
          </tr>
        </tbody>
      </table>

      <h2>Regla de titular y estados</h2>
      <p>
        El titular y el resumen solo afirman hechos confirmados mediante una prueba primaria competente o dos informaciones propias independientes. Cuando una afirmación procede de una sola fuente se atribuye expresamente en el texto, y cuando existen versiones incompatibles se recogen ambas con enlace al original.
      </p>

      <h2>Cada cuánto se actualiza</h2>
      <p>
        Cada pocos minutos se consultan las fuentes rápidas (agencias, avisos oficiales, radio y televisión públicas) sin usar ningún modelo de lenguaje. Cada media hora se elabora una edición completa con todas las fuentes, y a mitad de cada media hora se incorporan las novedades de las fuentes rápidas. Ante un acontecimiento crítico, su ficha se actualiza cada pocos minutos hasta que deja de haber novedades.
      </p>
      <p>
        La importancia de cada historia no depende de clics ni de redes sociales: combina a cuánta gente afecta, si algo cambia de verdad, cuántos orígenes independientes la cuentan, si hay que hacer algo pronto y cuánto hace de su última novedad.
      </p>
    </main>
  `;
}

/* --------------------------------------------------------------------------
   Routing (hash-based so every story has a shareable link and «atrás» works)
   -------------------------------------------------------------------------- */

function parseRoute(hash) {
  const path = decodeURIComponent((hash || "").replace(/^#\/?/, ""));
  if (path.startsWith("historia/")) return { view: "article", section: state.route.section, storyId: path.slice(9) };
  if (path.startsWith("story/")) return { view: "article", section: state.route.section, storyId: path.slice(6) };
  if (path.startsWith("seccion/")) {
    const label = SECTION_BY_SLUG[path.slice(8)];
    return { view: "front", section: label || "Portada", storyId: null };
  }
  if (path === "como-se-elabora") return { view: "method", section: state.route.section, storyId: null };
  return { view: "front", section: "Portada", storyId: null };
}

function render() {
  if (!state.data) return;
  setActiveTabs();
  renderDateline();
  if (state.route.view === "article") {
    renderArticlePage();
  } else if (state.route.view === "method") {
    renderMethodPage();
  } else {
    document.title =
      state.route.section === "Portada" ? "Portada · Actualidad verificada" : `${state.route.section} · Portada`;
    renderFrontPage();
  }
}

function onRouteChange() {
  state.route = parseRoute(location.hash);
  if (state.route.view === "front") {
    state.lastListHash = location.hash || "#";
    // Arriving at a list is the natural moment to show a pending edition
    if (state.pending) {
      state.data = state.pending;
      state.pending = null;
      hideUpdateBar();
    }
  }
  render();
  window.scrollTo({ top: 0, behavior: "instant" });
}

window.addEventListener("hashchange", onRouteChange);

sectionTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    const target = sectionHref(tab.dataset.section);
    if (location.hash === target || (target === "#" && !location.hash)) {
      onRouteChange();
    } else {
      location.hash = target;
    }
  });
});

window.addEventListener(
  "scroll",
  () => {
    headerEl.classList.toggle("is-scrolled", window.scrollY > 36);
  },
  { passive: true }
);

/* --------------------------------------------------------------------------
   Living edition: polling, update bar and offline state
   -------------------------------------------------------------------------- */

async function fetchEdition() {
  // «no-cache» revalidates with the server's ETag, so an unchanged edition costs a 304
  const res = await fetch("/api/edition", { cache: "no-cache", headers: { Accept: "application/json" } });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function countUpdatedStories(previous, next) {
  if (!previous) return 0;
  const sinceMs = Date.parse(previous.publishedAtIso);
  const stories = [...next.featured, ...next.compact.map((c) => next.storiesById?.[c.id]).filter(Boolean)];
  return stories.filter((s) => s.updatedAtIso && Date.parse(s.updatedAtIso) > sinceMs).length;
}

function hideUpdateBar() {
  if (!updateBarEl) return;
  updateBarEl.hidden = true;
  updateBarEl.innerHTML = "";
}

function showUpdateBar(next) {
  if (!updateBarEl) return;
  const changed = countUpdatedStories(state.data, next);
  const detail = changed > 0 ? ` · ${changed} ${changed === 1 ? "historia con novedades" : "historias con novedades"}` : "";
  updateBarEl.innerHTML = `
    <span class="tabular">Nueva edición de las ${escapeHtml(next.editionTime)}${escapeHtml(detail)}</span>
    <button type="button" class="update-bar-action" data-apply-edition="true">Ver ahora</button>
  `;
  updateBarEl.hidden = false;
}

function applyEdition(next) {
  state.data = next;
  state.pending = null;
  hideUpdateBar();
  render();
}

function canApplySilently() {
  return (
    document.visibilityState === "visible" &&
    state.route.view === "front" &&
    window.scrollY <= AUTO_APPLY_MAX_SCROLL &&
    !document.querySelector("details[open]")
  );
}

async function checkForNewEdition() {
  if (!state.data) return;
  try {
    const next = await fetchEdition();
    if (state.offline) {
      state.offline = false;
      renderDateline();
    }
    if (next.editionId === state.data.editionId) return;
    if (canApplySilently()) {
      applyEdition(next);
    } else {
      state.pending = next;
      showUpdateBar(next);
    }
  } catch {
    if (!state.offline) {
      state.offline = true;
      renderDateline();
    }
  }
}

document.addEventListener("click", (event) => {
  const apply = event.target.closest("[data-apply-edition]");
  if (apply && state.pending) {
    applyEdition(state.pending);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
});

let pollTimer = null;
function startPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    if (document.visibilityState === "visible") checkForNewEdition();
  }, POLL_INTERVAL_MS);
}

document.addEventListener("visibilitychange", () => {
  // Returning to the tab (or reopening the installed PWA) checks right away
  if (document.visibilityState === "visible") checkForNewEdition();
});
window.addEventListener("online", checkForNewEdition);
window.addEventListener("offline", () => {
  state.offline = true;
  renderDateline();
});

setInterval(renderDateline, CLOCK_INTERVAL_MS);

/* --------------------------------------------------------------------------
   Bootstrap
   -------------------------------------------------------------------------- */

function renderLoadError(noEditionYet) {
  appRoot.innerHTML = `
    <main class="broadsheet">
      <section class="edition-end edition-end-flat">
        <div class="edition-end-rule" aria-hidden="true"></div>
        <p class="edition-end-title">${
          noEditionYet ? "Todavía no hay ninguna edición publicada" : "No se pudo cargar la edición actual"
        }</p>
        <p class="edition-end-copy">${
          noEditionYet
            ? "La primera edición se publicará en cuanto se completen la recogida y la verificación de fuentes."
            : "Comprueba tu conexión e inténtalo de nuevo en unos minutos."
        }</p>
      </section>
    </main>`;
  if (datelineEl) datelineEl.textContent = noEditionYet ? "Preparando la primera edición" : "Sin conexión";
}

let visitContextComputed = false;

async function bootstrap() {
  if (!visitContextComputed) {
    computeVisitContext();
    visitContextComputed = true;
  }
  state.route = parseRoute(location.hash);
  if (state.route.view === "front") state.lastListHash = location.hash || "#";

  try {
    state.data = await fetchEdition();
  } catch (err) {
    renderLoadError(err && err.status === 503);
    // Keep trying: the first edition may be minutes away
    setTimeout(bootstrap, err && err.status === 503 ? 60 * 1000 : 30 * 1000);
    return;
  }

  render();
  startPolling();
}

if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // The app works without offline support
    });
  });
}

bootstrap();

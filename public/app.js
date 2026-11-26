const VISIT_KEY = "portada:lastVisitIso";
const STORY_SEEN_KEY = "portada:storySeenMap";

const state = {
  data: null,
  view: "front",       // "front" | "article" | "method"
  section: "Portada",  // "Portada" | "Nacional" | "Internacional" | "Economía"
  visitMode: "first",  // "first" | "recent" | "long" — computed strictly from localStorage
  previousVisitIso: null,
  storySeenBeforeSession: {},
  articleId: null,
};

const appRoot = document.getElementById("app-root");
const headerEl = document.getElementById("site-header");
const datelineEl = document.getElementById("edition-dateline");
const sourcesCountEl = document.getElementById("edition-sources-count");
const mobileTimeEl = document.getElementById("mobile-edition-time");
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
    localStorage.setItem(STORY_SEEN_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors in private browsing mode
  }
}

function computeVisitContext() {
  state.storySeenBeforeSession = getStorySeenMap();

  try {
    const previousIso = localStorage.getItem(VISIT_KEY);
    const nowIso = new Date().toISOString();
    localStorage.setItem(VISIT_KEY, nowIso);

    if (!previousIso) {
      state.visitMode = "first";
      state.previousVisitIso = null;
      return;
    }

    const prevMs = Date.parse(previousIso);
    if (Number.isNaN(prevMs)) {
      state.visitMode = "first";
      state.previousVisitIso = null;
      return;
    }

    state.previousVisitIso = previousIso;
    const diffHours = (Date.now() - prevMs) / (1000 * 60 * 60);
    if (diffHours > 48) {
      state.visitMode = "long";
    } else {
      state.visitMode = "recent";
    }
  } catch {
    state.visitMode = "first";
    state.previousVisitIso = null;
  }
}

function getRelevantRecentChanges() {
  const data = state.data;
  if (!data || state.visitMode !== "recent" || !state.previousVisitIso) return [];
  const allChanges = data.sinceLastVisit?.recentChanges || [];
  const prevMs = Date.parse(state.previousVisitIso);

  // Filter strictly to substantial updates newer than the reader's last visit
  const newer = allChanges.filter((item) => {
    if (!item.occurredAtIso) return true;
    const itemMs = Date.parse(item.occurredAtIso);
    return !Number.isNaN(itemMs) && itemMs > prevMs;
  });

  return newer.slice(0, 4);
}

function hasVisibleSinceVisit() {
  if (state.section !== "Portada") return false;
  if (state.visitMode === "long") {
    return Boolean(state.data?.sinceLastVisit?.longGapSummary);
  }
  if (state.visitMode === "recent") {
    return getRelevantRecentChanges().length > 0;
  }
  return false;
}

function setActiveTabs() {
  sectionTabs.forEach((tab) => {
    const isSelected = state.view === "front" && tab.dataset.section === state.section;
    tab.setAttribute("aria-selected", String(isSelected));
  });
}

function renderAlertsRibbon() {
  const data = state.data;
  if (!data.alerts || !data.alerts.length || (state.section !== "Portada" && state.section !== "Nacional")) {
    return "";
  }

  const items = data.alerts
    .map(
      (alert) => `
        <a class="alert-inline-link" href="#story/${escapeHtml(alert.storyId)}" data-open-story="${escapeHtml(alert.storyId)}">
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

  const changes = getRelevantRecentChanges();
  return `
    <ul class="rail-updates-list">
      ${changes
        .map((item) => {
          const parts = item.text.split(": ");
          const topic = parts.length > 1 ? parts[0] : "";
          const rest = parts.length > 1 ? parts.slice(1).join(": ") : item.text;
          return `
            <li>
              <a class="rail-update-link" href="#story/${escapeHtml(item.storyId)}" data-open-story="${escapeHtml(item.storyId)}">
                ${topic ? `<span class="rail-update-topic">${escapeHtml(topic)}:</span> ` : ""}${escapeHtml(rest)}
              </a>
            </li>
          `;
        })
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
      <a class="editorial-card-link" href="#story/${escapeHtml(story.id)}" data-open-story="${escapeHtml(story.id)}">
        ${
          includeImage && story.image
            ? `
              <div class="media-frame-4x3">
                <img src="${escapeHtml(story.image)}" alt="${escapeHtml(story.imageAlt || story.headline)}" width="360" height="270" loading="lazy" />
              </div>
            `
            : ""
        }
        <h2 class="story-headline">${escapeHtml(story.headline)}</h2>
        <p class="story-summary">${escapeHtml(story.summary)}</p>
        <p class="story-meta tabular">${escapeHtml(story.meta)}</p>
      </a>
    </article>
  `;
}

function renderFrontPage() {
  const data = state.data;
  const featured =
    state.section === "Portada"
      ? data.featured
      : data.featured.filter((story) => story.section === state.section);

  const compact =
    state.section === "Portada"
      ? data.compact
      : data.compact.filter((item) => item.section === state.section);

  if (!featured.length && !compact.length) {
    appRoot.innerHTML = `
      <main class="broadsheet">
        <section class="edition-end" style="border-top: 0; margin-top: 2rem;">
          <p class="edition-end-title">Sin historias en ${escapeHtml(state.section)} en esta edición</p>
          <p class="edition-end-copy">No hay acontecimientos activos por encima del umbral de importancia en esta sección.</p>
        </section>
      </main>
    `;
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
    if (idx === noPhotoIndex && !spotlightStory) {
      spotlightStory = story;
    } else {
      twoColStories.push(story);
    }
  });

  const openerHtml = lead
    ? `
      <section class="band-opener" aria-label="Apertura de portada">
        <article class="opener-lead">
          <a class="lead-story-link" href="#story/${escapeHtml(lead.id)}" data-open-story="${escapeHtml(lead.id)}">
            <h1 class="lead-headline">${escapeHtml(lead.headline)}</h1>
            <p class="lead-summary">${escapeHtml(lead.summary)}</p>
            <p class="story-meta tabular">${escapeHtml(lead.meta)}</p>
            ${
              lead.image
                ? `
                  <figure class="lead-figure">
                    <div class="media-frame-16x9">
                      <img src="${escapeHtml(lead.image)}" alt="${escapeHtml(lead.imageAlt || lead.headline)}" width="740" height="416" />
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
          ${railStories
            .map((story, idx) => renderRailStory(story, showingSinceVisit ? true : idx === 0))
            .join("")}
        </div>
      </section>
    `
    : "";

  // Render remaining 2-column feature spreads in pairs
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
                  <a class="editorial-card-link two-col-layout ${story.image ? "" : "no-image"}" href="#story/${escapeHtml(story.id)}" data-open-story="${escapeHtml(story.id)}">
                    <div>
                      <h2 class="story-headline">${escapeHtml(story.headline)}</h2>
                      <p class="story-summary">${escapeHtml(story.summary)}</p>
                      <p class="story-meta tabular">${escapeHtml(story.meta)}</p>
                    </div>
                    ${
                      story.image
                        ? `
                          <div class="media-frame-4x3">
                            <img src="${escapeHtml(story.image)}" alt="${escapeHtml(story.imageAlt || story.headline)}" width="184" height="138" loading="lazy" />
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
      const single = pair[0];
      spreadsHtml += `
        <section class="band-full-spotlight" aria-label="Destacada">
          <a class="spotlight-link" href="#story/${escapeHtml(single.id)}" data-open-story="${escapeHtml(single.id)}">
            <h2 class="story-headline">${escapeHtml(single.headline)}</h2>
            <div>
              <p class="story-summary">${escapeHtml(single.summary)}</p>
              <p class="story-meta tabular">${escapeHtml(single.meta)}</p>
            </div>
          </a>
        </section>
      `;
    }
  }

  const spotlightHtml = spotlightStory
    ? `
      <section class="band-full-spotlight" aria-label="Enfoque sin fotografía">
        <a class="spotlight-link" href="#story/${escapeHtml(spotlightStory.id)}" data-open-story="${escapeHtml(spotlightStory.id)}">
          <h2 class="story-headline">${escapeHtml(spotlightStory.headline)}</h2>
          <div>
            <p class="story-summary">${escapeHtml(spotlightStory.summary)}</p>
            <p class="story-meta tabular">${escapeHtml(spotlightStory.meta)}</p>
          </div>
        </a>
      </section>
    `
    : "";

  const compactHtml = compact.length
    ? `
      <section class="band-compact" aria-label="También hoy">
        <div class="compact-header">
          <h2>También hoy</h2>
          <span class="compact-count tabular">${compact.length} historias en portada</span>
        </div>
        <ul class="compact-grid">
          ${compact
            .map(
              (item) => `
                <li class="compact-item">
                  <a class="compact-link" href="#story/${escapeHtml(item.id)}" data-open-story="${escapeHtml(item.id)}">
                    <span class="compact-headline">${escapeHtml(item.headline)}</span>
                    <span class="compact-meta tabular">${escapeHtml(item.meta)}</span>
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
          Edición de las ${escapeHtml(data.editionTime)} · ${totalShown} historias seleccionadas de ${data.totalSources} fuentes ·
          <a href="#como-se-elabora" data-open-method="true">Cómo se elabora</a>
        </p>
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

function findStoryById(id) {
  const data = state.data;
  if (!data) return null;
  return (
    data.featured.find((item) => item.id === id) ||
    (data.storiesById && data.storiesById[id]) ||
    data.featured[0] ||
    null
  );
}

function renderArticlePage() {
  const story = findStoryById(state.articleId);
  if (!story) return;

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
          <img src="${escapeHtml(story.image)}" alt="${escapeHtml(story.imageAlt || story.headline)}" width="740" height="416" />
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
            <span class="timeline-proof">${escapeHtml(ev.proof)}</span>
          </div>
        </li>
      `
    )
    .join("");

  const relatedHtml =
    story.related && story.related.length
      ? `
        <section class="article-subblock" aria-label="Relacionado con">
          <h2>Relacionado con</h2>
          <ul class="related-list">
            ${story.related
              .map((title) => `<li><a href="#portada" data-back-front="true">${escapeHtml(title)}</a></li>`)
              .join("")}
          </ul>
        </section>
      `
      : "";

  appRoot.innerHTML = `
    <main class="article-shell">
      <div class="back-bar">
        <button type="button" class="back-link" data-back-front="true">← Volver a Portada</button>
        <span>·</span>
        <span>${escapeHtml(story.section)}</span>
      </div>

      <header class="article-header-full">
        <h1 class="article-headline">${escapeHtml(story.headline)}</h1>
        <div class="article-header-bottom">
          <p class="article-standfirst">${escapeHtml(story.summary)}</p>
          <div class="article-byline tabular">
            <strong>Redacción automática a partir de ${story.sourcesCount} ${story.sourcesCount === 1 ? "fuente" : "fuentes"}</strong>
            <span>Publicado ${escapeHtml(story.publishedAt)} · Actualizado ${escapeHtml(story.updatedAt)}</span>
            <a href="#como-se-elabora" data-open-method="true">Cómo se elabora</a>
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

          ${relatedHtml}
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
  appRoot.innerHTML = `
    <main class="method-shell">
      <div class="back-bar">
        <button type="button" class="back-link" data-back-front="true">← Volver a Portada</button>
      </div>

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
    </main>
  `;
}

function render() {
  if (!state.data) return;
  setActiveTabs();
  if (state.view === "front") {
    renderFrontPage();
  } else if (state.view === "article") {
    renderArticlePage();
  } else {
    renderMethodPage();
  }
}

document.addEventListener("click", (event) => {
  const storyTrigger = event.target.closest("[data-open-story]");
  if (storyTrigger) {
    event.preventDefault();
    state.articleId = storyTrigger.dataset.openStory;
    state.view = "article";
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }

  const backTrigger = event.target.closest("[data-back-front]");
  if (backTrigger) {
    event.preventDefault();
    state.view = "front";
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }

  const methodTrigger = event.target.closest("[data-open-method]");
  if (methodTrigger) {
    event.preventDefault();
    state.view = "method";
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }

  const tabTrigger = event.target.closest(".section-tab");
  if (tabTrigger) {
    state.section = tabTrigger.dataset.section;
    state.view = "front";
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  }
});

window.addEventListener(
  "scroll",
  () => {
    headerEl.classList.toggle("is-scrolled", window.scrollY > 36);
  },
  { passive: true }
);

async function bootstrap() {
  computeVisitContext();
  let res;
  try {
    res = await fetch("/api/edition");
  } catch {
    res = null;
  }
  if (!res || !res.ok) {
    const noEditionYet = res?.status === 503;
    appRoot.innerHTML = `
      <main class="broadsheet">
        <section class="edition-end">
          <div class="edition-end-rule"></div>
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
    return;
  }
  state.data = await res.json();
  state.articleId = state.data.featured[0]?.id ?? null;

  if (datelineEl) {
    datelineEl.textContent = `${state.data.editionDate} · Edición de las ${state.data.editionTime}${
      state.data.isDemoData ? " · Datos de demostración" : ""
    }`;
  }
  if (sourcesCountEl) {
    sourcesCountEl.textContent = `${state.data.totalSources} fuentes activas`;
  }
  if (mobileTimeEl) {
    mobileTimeEl.textContent = `Edición ${state.data.editionTime}`;
  }

  render();
}

bootstrap();

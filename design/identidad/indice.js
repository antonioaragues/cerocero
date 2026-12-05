/* cerocero · Índice de «Lo importante»: tres formas, con vistas Lo importante / Nacional / Ficha. */

const STORIES = [
  {
    short: "Reforma ferroviaria: datos de Adif",
    headline: "El Congreso aprueba la reforma ferroviaria y obliga a Adif a publicar datos mensuales de incidencias",
    summary:
      "La norma exige desglosar retrasos, cancelaciones y causas técnicas por línea a partir de marzo. El Ministerio sostiene que reducirá las averías un 30%; los sindicatos cuestionan el presupuesto.",
    meta: "Nacional · 9 fuentes · 1 cuestión abierta",
    image: "../assets/cercanias-lead.jpg",
    alt: "Tren de Cercanías llegando a una estación cubierta",
  },
  {
    short: "El IPC baja al 2,4%",
    headline: "El IPC se modera al 2,4% en noviembre por el abaratamiento de la electricidad",
    summary: "Es la tasa más baja desde la primavera. La subyacente se mantiene en el 2,2%.",
    meta: "Economía · 7 fuentes · 1 cuestión abierta",
  },
  {
    short: "Bruselas investiga el acceso a datos",
    headline: "La Comisión Europea abre una investigación sobre el acceso a datos para investigadores",
    summary: "El expediente afecta a tres plataformas; la Comisión y las empresas discrepan sobre el alcance de la obligación.",
    meta: "Internacional · 8 fuentes · 1 cuestión en disputa",
  },
  {
    short: "Calendario de vacunación 2027",
    headline: "Sanidad y las comunidades aprueban el calendario común de vacunación para 2027",
    summary: "Incluye la vacuna frente al virus respiratorio sincitial para mayores de 75 años en todo el territorio.",
    meta: "Nacional · 5 fuentes · 3 orígenes independientes",
  },
  {
    short: "Supremo: gastos hipotecarios",
    headline: "El Tribunal Supremo fija doctrina sobre los plazos de devolución de gastos hipotecarios",
    summary: "El plazo de cinco años empieza a contar desde la sentencia que declara nula la cláusula.",
    meta: "Nacional · 6 fuentes",
  },
];

const NACIONAL = [
  STORIES[0],
  STORIES[3],
  STORIES[4],
  {
    headline: "La DGT inicia el lunes una campaña de vigilancia del transporte escolar en carreteras secundarias",
    summary: "Durará dos semanas y se centrará en la documentación de los vehículos y el uso del cinturón.",
    meta: "Nacional · 2 fuentes",
  },
];

const SECTIONS = ["Lo importante", "Nacional", "Internacional", "Economía", "Tecnología", "Ciencia", "Cultura", "Todo el día"];

const CLAIMS = [
  {
    state: ["Confirmado", "#146c4a"],
    text: "La inflación interanual bajó al 2,4% en noviembre, dos décimas menos que en octubre.",
    quote: "La tasa de variación anual del IPC general en el mes de noviembre se sitúa en el 2,4%",
    source: "INE · nota de prensa",
  },
  {
    state: ["Según", "#1f47b8"],
    text: "El Ministerio de Economía atribuye la moderación al abaratamiento de la electricidad.",
    quote: "la bajada de los precios de la electricidad explica buena parte de la moderación",
    source: "Ministerio de Economía",
  },
  { state: ["Abierto", "#6b7080"], text: "Si la bajada de la electricidad se mantendrá en diciembre." },
];

const SOURCES = [
  ["Oficiales", ["INE · nota de prensa", "Ministerio de Economía"]],
  ["Información propia", ["El Mundo", "Expansión"]],
  ["Mismo teletipo", ["EFE", "Europa Press", "El País"]],
];

const VIEWS = [
  ["front", "Lo importante"],
  ["section", "Nacional"],
  ["story", "Ficha desde Lo importante"],
];

const VARIANTS = [
  {
    key: "num",
    name: "Números al margen",
    idea: "el índice es la propia numeración de la lista, colgada en el margen",
    text:
      "No hay una lista aparte: cada historia de «Lo importante» lleva su número grande en el margen izquierdo, como las llamadas de un periódico. Lo leído se apaga. En la ficha, el margen muestra «2 de 5» y la siguiente. En las secciones no hay números, porque no son una selección cerrada.",
    pros: ["Cero elementos nuevos: reutiliza la numeración que ya existe.", "Muy de periódico; refuerza que la selección es cerrada y ordenada."],
    cons: ["No da una vista de conjunto de lo que queda; hay que desplazar.", "En la ficha, el número solo no dice mucho sin el título de la siguiente."],
  },
  {
    key: "bar",
    name: "Barra de la edición",
    idea: "una barra de cinco tramos bajo la cabecera, solo en «Lo importante»",
    text:
      "Los márgenes quedan vacíos en todas partes. En «Lo importante», bajo la cabecera, aparece una barra fina dividida en tantos tramos como historias; cada tramo se rellena al leerla y al pasar el ratón muestra su titular. En la ficha, la misma barra marca dónde estás, con anterior y siguiente en los extremos. En Nacional, la barra no existe.",
    pros: ["Libera los dos márgenes por completo.", "Se lee de un vistazo, como el progreso de un capítulo."],
    cons: ["Una barra de progreso puede sentirse de app, no de periódico.", "Añade una franja más bajo la cabecera."],
  },
  {
    key: "cnt",
    name: "Cuenta atrás",
    idea: "en el margen solo hay un número grande que baja hasta «0»",
    text:
      "El margen izquierdo de «Lo importante» muestra un único número, en la misma letra que el «0» final: las historias que te quedan. Baja mientras lees y, al llegar al final, coincide con el «0» que cierra la portada. Sustituye al contador de la cabecera en escritorio. En la ficha indica las que quedan y la siguiente; en Nacional, nada.",
    pros: ["Lo más identitario: lleva el «0» de la marca a toda la portada.", "Un solo elemento, sin texto que leer."],
    cons: ["No permite saltar a una historia concreta.", "Un número grande que cambia puede llamar la atención mientras lees."],
  },
];

const views = { num: "front", bar: "front", cnt: "front" };

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

function header(activeIndex, pending, showCounter = true) {
  const nav = SECTIONS.map((s, i) => `<span class="dk-nav-item${i === activeIndex ? " is-active" : ""}">${s}</span>`).join("");
  return `
    <header class="dk-header">
      <div class="dk-header-row">
        <span class="wm wm-d dk-wm"><span class="wm-text">cerocero</span></span>
        <nav class="dk-nav" aria-label="Secciones">${nav}</nav>
        <div class="dk-header-end">
          ${showCounter ? `<span class="m-pending tabular" data-pending>${pending === 0 ? "Al día" : `${pending} pendientes`}</span>` : `<span class="m-pending ix-ghost" aria-hidden="true">&nbsp;</span>`}
          <span class="dk-link">Cómo se elabora</span>
        </div>
      </div>
    </header>`;
}

function grid({ left = "", center, right = "" }) {
  return `
    <div class="dk-grid">
      <aside class="dk-rail">${left}</aside>
      <main class="dk-col">${center}</main>
      <aside class="dk-aside">${right}</aside>
    </div>`;
}

function storyBlock(s, i, { lead = false, numbered = false } = {}) {
  const num = numbered ? `<span class="ix-num tabular" aria-hidden="true">${i + 1}</span>` : "";
  if (lead)
    return `
      <article class="dk-lead ix-story" data-story>
        ${num}
        <img src="${s.image}" alt="${s.alt}" />
        <h2>${s.headline}</h2>
        <p>${s.summary}</p>
        <p class="m-meta">${s.meta}</p>
      </article>`;
  return `
    <article class="dk-item ix-story" data-story>
      ${num}
      <h3>${s.headline}</h3>
      <p>${s.summary}</p>
      <p class="m-meta">${s.meta}</p>
    </article>`;
}

function frontColumn({ numbered = false } = {}) {
  return `
    <p class="ix-edition">Edición de las 19:30 · hace 4 min</p>
    ${STORIES.map((s, i) => storyBlock(s, i, { lead: i === 0, numbered })).join("")}
    <div class="m-end m-end-e dk-end">
      <span class="m-end-zero-e tabular">«0»</span>
      <p>pendientes</p>
      <small>Estás al día. Próxima edición hacia las 20:00.</small>
    </div>`;
}

function sectionColumn() {
  return `
    <p class="ix-section-title">Nacional <span>4 historias</span></p>
    ${NACIONAL.map((s, i) => storyBlock(s, i, { lead: i === 0 })).join("")}`;
}

function storyColumn() {
  const s = STORIES[1];
  return `
    <p class="dk-back">← Lo importante</p>
    <h2 class="dk-story-title">${s.headline}</h2>
    <p class="dk-story-summary">${s.summary}</p>
    <p class="m-meta">Economía · Actualizado 19:42</p>
    ${CLAIMS.map(
      (c) => `
      <section class="m-claim dk-claim" style="--state:${c.state[1]}">
        <h4>${c.state[0]}</h4>
        <p>${c.text}</p>
        ${
          c.quote
            ? `<blockquote><mark>«${c.quote}»</mark><cite><a href="#">${c.source} · documento original</a></cite></blockquote>`
            : `<p class="m-meta">Ninguna fuente lo ha documentado todavía.</p>`
        }
      </section>`
    ).join("")}`;
}

function sourcesAside() {
  return `
    <div class="dk-aside-inner">
      <p class="dk-aside-title tabular">7 fuentes · 3 orígenes independientes</p>
      ${SOURCES.map(
        ([title, list]) => `
        <p class="dk-aside-sub">${title}</p>
        <ul class="dk-sources">${list.map((x) => `<li><a href="#">${x}</a></li>`).join("")}</ul>`
      ).join("")}
    </div>`;
}

function nextLink() {
  return `<a class="ix-next" href="#"><small>Siguiente</small>${STORIES[2].short}</a>`;
}

// ---------------------------------------------------------------------------
// Variant bodies
// ---------------------------------------------------------------------------

function body(key, view) {
  // Nacional: the same for every design — no index at all
  if (view === "section") return header(1, 5) + grid({ center: sectionColumn() });

  if (key === "num") {
    if (view === "front") return header(0, 5) + grid({ center: frontColumn({ numbered: true }) });
    return (
      header(0, 3) +
      grid({
        left: `<div class="ix-story-num"><span class="ix-num-big tabular">2</span><span class="ix-of">de 5 en Lo importante</span>${nextLink()}</div>`,
        center: storyColumn(),
        right: sourcesAside(),
      })
    );
  }

  if (key === "bar") {
    const segs = (current = -1, read = -1) =>
      STORIES.map(
        (s, i) =>
          `<span class="ix-seg${i <= read ? " is-read" : ""}${i === current ? " is-current" : ""}" data-seg><span class="ix-seg-tip">${i + 1}. ${s.short}</span></span>`
      ).join("");
    const bar = (label, current, read, ends = "") => `
      <div class="ix-bar">
        <div class="ix-bar-inner">
          <span class="ix-bar-label tabular" data-bar-label>${label}</span>
          <div class="ix-segs">${segs(current, read)}</div>
          ${ends}
        </div>
      </div>`;
    if (view === "front") return header(0, 5) + bar("Lo importante · 0 de 5 leídas", 0, -1) + grid({ center: frontColumn() });
    return (
      header(0, 3) +
      bar(
        "Lo importante · 2 de 5",
        1,
        1,
        `<span class="ix-bar-ends"><a href="#">← Anterior</a><a href="#">Siguiente →</a></span>`
      ) +
      grid({ center: storyColumn(), right: sourcesAside() })
    );
  }

  // Cuenta atrás
  if (view === "front")
    return (
      header(0, 5, false) +
      grid({
        left: `<div class="ix-count"><span class="ix-count-n tabular" data-count>«5»</span><span class="ix-count-label" data-count-label>pendientes en Lo importante</span></div>`,
        center: frontColumn(),
      })
    );
  return (
    header(0, 3, false) +
    grid({
      left: `<div class="ix-count"><span class="ix-count-n tabular">«3»</span><span class="ix-count-label">pendientes en Lo importante</span>${nextLink()}</div>`,
      center: storyColumn(),
      right: sourcesAside(),
    })
  );
}

function urlFor(view) {
  return view === "front" ? "cerocero.org" : view === "section" ? "cerocero.org/#seccion/nacional" : "cerocero.org/#historia/ipc-noviembre";
}

function frame(v) {
  const view = views[v.key];
  const tabs = VIEWS.map(
    ([id, label]) =>
      `<button type="button" role="tab" aria-selected="${id === view}" data-variant="${v.key}" data-view="${id}">${label}</button>`
  ).join("");
  return `
    <div class="ix-tabs" role="tablist" aria-label="Vista">${tabs}</div>
    <div class="dk-browser">
      <div class="dk-chrome">
        <span class="dk-lights" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="dk-url">${urlFor(view)}</span>
      </div>
      <div class="dk-screen ix-screen ix-v-${v.key}" data-variant="${v.key}" data-view="${view}">${body(v.key, view)}</div>
    </div>`;
}

function section(v) {
  return `
    <section class="prop p-e ix-variant" id="v-${v.key}" aria-labelledby="t-${v.key}">
      <div class="doc-shell prop-body">
        <div class="ix-intro">
          <div class="prop-intro">
            <h2 id="t-${v.key}">${v.name}</h2>
            <p class="prop-idea">${v.idea}</p>
            <p>${v.text}</p>
          </div>
          <div class="verdict">
            <h3>A favor</h3>
            <ul>${v.pros.map((x) => `<li>${x}</li>`).join("")}</ul>
            <h3>En contra</h3>
            <ul>${v.cons.map((x) => `<li>${x}</li>`).join("")}</ul>
          </div>
        </div>
        <div class="ix-frame" data-frame="${v.key}">${frame(v)}</div>
      </div>
    </section>`;
}

// ---------------------------------------------------------------------------
// Reading progress inside the «Lo importante» view
// ---------------------------------------------------------------------------

function wire(screen) {
  if (screen.dataset.view !== "front") return;
  const stories = [...screen.querySelectorAll("[data-story]")];
  const counter = screen.querySelector("[data-pending]");
  const nums = [...screen.querySelectorAll(".ix-num")];
  const segs = [...screen.querySelectorAll("[data-seg]")];
  const barLabel = screen.querySelector("[data-bar-label]");
  const count = screen.querySelector("[data-count]");
  const countLabel = screen.querySelector("[data-count-label]");

  const update = () => {
    const box = screen.getBoundingClientRect();
    const atEnd = screen.scrollTop >= screen.scrollHeight - screen.clientHeight - 4;
    const line = box.top + box.height * 0.35;
    const read = stories.map((s) => atEnd || s.getBoundingClientRect().bottom < line);
    const n = read.filter(Boolean).length;
    const pending = stories.length - n;
    const current = read.indexOf(false);
    nums.forEach((el, i) => el.classList.toggle("is-read", read[i]));
    segs.forEach((el, i) => {
      el.classList.toggle("is-read", read[i]);
      el.classList.toggle("is-current", i === current);
    });
    if (barLabel) barLabel.textContent = pending === 0 ? "Lo importante · al día" : `Lo importante · ${n} de ${stories.length} leídas`;
    if (counter) {
      counter.textContent = pending === 0 ? "Al día" : `${pending} pendiente${pending === 1 ? "" : "s"}`;
      counter.classList.toggle("is-zero", pending === 0);
    }
    if (count) {
      count.textContent = `«${pending}»`;
      countLabel.textContent = pending === 0 ? "Estás al día" : `pendiente${pending === 1 ? "" : "s"} en Lo importante`;
    }
  };
  screen.addEventListener("scroll", update, { passive: true });
  update();
}

function renderFrame(key) {
  const v = VARIANTS.find((x) => x.key === key);
  const holder = document.querySelector(`[data-frame="${key}"]`);
  holder.innerHTML = frame(v);
  wire(holder.querySelector(".ix-screen"));
}

document.getElementById("ix-nav").innerHTML = VARIANTS.map((v) => `<a href="#v-${v.key}">${v.name}</a>`).join("");
document.getElementById("ix-variants").innerHTML = VARIANTS.map(section).join("");
document.querySelectorAll(".ix-screen").forEach(wire);

document.addEventListener("click", (event) => {
  const tab = event.target.closest("[data-view][data-variant][role='tab']");
  if (!tab) return;
  views[tab.dataset.variant] = tab.dataset.view;
  renderFrame(tab.dataset.variant);
});

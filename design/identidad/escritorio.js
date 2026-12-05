/* cerocero · Mezcla (Literal + Al día) en escritorio: portada y ficha a 1240 px. */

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
    isNew: true,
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

const SECTIONS = ["Lo importante", "Nacional", "Internacional", "Economía", "Tecnología", "Ciencia", "Cultura", "Todo el día"];

const SOURCES = [
  ["Origen oficial", ["INE · nota de prensa", "Ministerio de Economía"]],
  ["Agencias", ["EFE", "Europa Press"]],
  ["Medios", ["El País", "El Mundo", "Expansión"]],
];

const CLAIMS = [
  {
    state: ["Confirmado", "#146c4a"],
    text: "La inflación interanual bajó al 2,4% en noviembre, dos décimas menos que en octubre.",
    quote: "La tasa de variación anual del IPC general en el mes de noviembre se sitúa en el 2,4%",
    source: "INE · nota de prensa",
    also: "Lo recogen también EFE, Europa Press, El País y Expansión.",
  },
  {
    state: ["Según", "#1f47b8"],
    text: "El Ministerio de Economía atribuye la moderación al abaratamiento de la electricidad.",
    quote: "la bajada de los precios de la electricidad explica buena parte de la moderación",
    source: "Ministerio de Economía",
  },
  {
    state: ["En disputa", "#9a5800"],
    text: "Si la moderación se debe a la electricidad o a los alimentos.",
    versions: [
      ["Ministerio de Economía", "la bajada de los precios de la electricidad explica buena parte de la moderación"],
      ["El Mundo, citando a Funcas", "el abaratamiento de los alimentos frescos pesa tanto como la energía"],
    ],
  },
  { state: ["Abierto", "#6b7080"], text: "Si la bajada de la electricidad se mantendrá en diciembre." },
];

const wordmark = `<span class="wm wm-d dk-wm"><span class="wm-text">cerocero</span></span>`;

function dkHeader(pending) {
  const nav = SECTIONS.map((s, i) => `<span class="dk-nav-item${i === 0 ? " is-active" : ""}">${s}</span>`).join("");
  return `
    <header class="dk-header">
      <div class="dk-header-row">
        ${wordmark}
        <nav class="dk-nav" aria-label="Secciones">${nav}</nav>
        <div class="dk-header-end">
          <span class="m-pending tabular" data-dk-pending>${pending} pendientes</span>
          <span class="dk-link">Cómo se elabora</span>
        </div>
      </div>
    </header>`;
}

function rail(activeIndex = -1, readUpTo = -1) {
  const items = STORIES.map(
    (s, i) => `
      <li class="${i <= readUpTo ? "is-read" : ""}${i === activeIndex ? " is-current" : ""}" data-rail-item>
        <span class="dk-rail-dot" aria-hidden="true"></span>${s.short}
      </li>`
  ).join("");
  return `
    <div class="dk-rail-inner">
      <p class="dk-rail-title">Lo importante</p>
      <ol class="dk-rail-list">${items}</ol>
      <p class="dk-rail-foot tabular" data-dk-rail-foot>${STORIES.length - readUpTo - 1} por leer</p>
    </div>`;
}

function frontColumn() {
  const [lead, ...rest] = STORIES;
  const items = rest
    .map(
      (s) => `
      <article class="dk-item" data-dk-story>
        <h3>${s.isNew ? `<span class="m-new">Nuevo</span> ` : ""}${s.headline}</h3>
        <p>${s.summary}</p>
        <p class="m-meta">${s.meta}</p>
      </article>`
    )
    .join("");
  return `
    <section class="dk-alerts" aria-label="Avisos">
      <p><strong>Aviso</strong> AEMET mantiene el aviso rojo por lluvias en el litoral de Valencia hasta las 22:00</p>
    </section>
    <article class="dk-lead" data-dk-story>
      <img src="${lead.image}" alt="${lead.alt}" />
      <h2>${lead.headline}</h2>
      <p>${lead.summary}</p>
      <p class="m-meta">${lead.meta}</p>
    </article>
    ${items}
    <div class="m-end m-end-e dk-end">
      <span class="m-end-zero-e tabular">«0»</span>
      <p>pendientes</p>
      <small>Estás al día. Próxima edición hacia las 20:00.</small>
    </div>`;
}

function frontAside() {
  return `
    <div class="dk-aside-inner">
      <p class="dk-aside-title">Edición de las 19:30</p>
      <p class="dk-aside-text">Próxima hacia las 20:00. Cinco historias: cuando llegas al final, estás al día.</p>
      <p class="dk-aside-title">Cómo leer cerocero</p>
      <p class="dk-aside-text"><mark class="dk-mark">Lo subrayado</mark> es el fragmento literal del documento original, enlazado.</p>
      <ul class="dk-legend">
        <li style="--state:#146c4a">Confirmado: lo documentan varias fuentes</li>
        <li style="--state:#1f47b8">Según: lo afirma alguien, atribuido</li>
        <li style="--state:#9a5800">En disputa: las fuentes discrepan</li>
        <li style="--state:#6b7080">Abierto: nadie lo ha documentado aún</li>
      </ul>
    </div>`;
}

function storyColumn() {
  const s = STORIES[1];
  const claims = CLAIMS.map((c) => {
    let evidence = "";
    if (c.quote)
      evidence = `<blockquote><mark>«${c.quote}»</mark><cite><a href="#">${c.source} · documento original</a></cite>${c.also ? `<small>${c.also}</small>` : ""}</blockquote>`;
    else if (c.versions)
      evidence = c.versions
        .map(([who, q]) => `<blockquote><mark>«${q}»</mark><cite><a href="#">${who}</a></cite></blockquote>`)
        .join("");
    else evidence = `<p class="m-meta">Ninguna fuente lo ha documentado todavía.</p>`;
    return `
      <section class="m-claim dk-claim" style="--state:${c.state[1]}">
        <h4>${c.state[0]}</h4>
        <p>${c.text}</p>
        ${evidence}
      </section>`;
  }).join("");
  return `
    <p class="dk-back">← Lo importante</p>
    <h2 class="dk-story-title">${s.headline}</h2>
    <p class="dk-story-summary">${s.summary} El Ministerio lo atribuye a la electricidad; otras fuentes señalan también a los alimentos.</p>
    <p class="m-meta">Economía · Actualizado 19:42</p>
    ${claims}`;
}

function storyAside() {
  const groups = SOURCES.map(
    ([title, list]) => `
      <p class="dk-aside-sub">${title}</p>
      <ul class="dk-sources">${list.map((x) => `<li><a href="#">${x}</a></li>`).join("")}</ul>`
  ).join("");
  return `
    <div class="dk-aside-inner">
      <p class="dk-aside-title tabular">7 fuentes · 3 orígenes independientes</p>
      ${groups}
      <p class="dk-aside-text dk-aside-note">Las agencias y los medios que solo repiten la nota del INE cuentan como fuentes, pero no como orígenes independientes.</p>
    </div>`;
}

function browser(url, body, label) {
  return `
    <figure class="dk-figure">
      <div class="dk-browser" aria-label="${label}">
        <div class="dk-chrome">
          <span class="dk-lights" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="dk-url">${url}</span>
        </div>
        <div class="dk-screen">${body}</div>
      </div>
      <figcaption>${label}</figcaption>
    </figure>`;
}

function desktopSection() {
  const front = `
    ${dkHeader(STORIES.length)}
    <div class="dk-grid">
      <aside class="dk-rail">${rail()}</aside>
      <main class="dk-col">${frontColumn()}</main>
      <aside class="dk-aside">${frontAside()}</aside>
    </div>`;
  const story = `
    ${dkHeader(3)}
    <div class="dk-grid">
      <aside class="dk-rail">${rail(1, 1)}</aside>
      <main class="dk-col">${storyColumn()}</main>
      <aside class="dk-aside">${storyAside()}</aside>
    </div>`;
  return `
    <section class="prop p-e dk-section" id="p-e-escritorio" aria-labelledby="t-e-dk">
      <div class="doc-shell prop-body">
        <div class="prop-intro">
          <h2 id="t-e-dk">Mezcla en escritorio</h2>
          <p class="prop-idea">la misma columna de lectura; los márgenes trabajan</p>
          <p>La columna central no cambia respecto al móvil: 680 px, la medida cómoda de lectura. El ancho extra no se rellena con más noticias, porque la portada sigue siendo finita. A la izquierda, el índice de la portada marca lo que ya has leído; es el contador de pendientes en forma de lista. A la derecha, en la portada, la leyenda de cómo leer cerocero; en la ficha, las fuentes agrupadas por tipo de origen. Desplaza la portada para ver cómo avanzan el índice y el contador.</p>
        </div>
        ${browser("cerocero.org", front, "Portada a 1240 px")}
        ${browser("cerocero.org/#historia/ipc-noviembre", story, "Ficha a 1240 px")}
      </div>
    </section>`;
}

// Mount right after the mix proposal and add it to the navigation
document.getElementById("p-e").insertAdjacentHTML("afterend", desktopSection());
document.getElementById("doc-nav").insertAdjacentHTML("beforeend", `<a href="#p-e-escritorio">Mezcla en escritorio</a>`);

// Front page: mark stories as read once their bottom passes the upper third of the screen
const frontScreen = document.querySelector("#p-e-escritorio .dk-screen");
if (frontScreen) {
  const stories = [...frontScreen.querySelectorAll("[data-dk-story]")];
  const railItems = [...frontScreen.querySelectorAll("[data-rail-item]")];
  const counter = frontScreen.querySelector("[data-dk-pending]");
  const foot = frontScreen.querySelector("[data-dk-rail-foot]");
  const update = () => {
    const box = frontScreen.getBoundingClientRect();
    const atEnd = frontScreen.scrollTop >= frontScreen.scrollHeight - frontScreen.clientHeight - 4;
    const line = box.top + box.height * 0.35;
    let read = 0;
    stories.forEach((s, i) => {
      const isRead = atEnd || s.getBoundingClientRect().bottom < line;
      railItems[i].classList.toggle("is-read", isRead);
      if (isRead) read += 1;
    });
    const current = stories.findIndex((s, i) => !railItems[i].classList.contains("is-read"));
    railItems.forEach((li, i) => li.classList.toggle("is-current", i === current));
    const pending = stories.length - read;
    counter.textContent = pending === 0 ? "Al día" : `${pending} pendiente${pending === 1 ? "" : "s"}`;
    counter.classList.toggle("is-zero", pending === 0);
    foot.textContent = pending === 0 ? "Estás al día" : `${pending} por leer`;
  };
  frontScreen.addEventListener("scroll", update, { passive: true });
  update();
}

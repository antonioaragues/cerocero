/* cerocero · Márgenes de escritorio: tres variantes con portada y ficha a 1240 px. */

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

const SECTIONS = ["Lo importante", "Nacional", "Internacional", "Economía", "Tecnología", "Ciencia", "Cultura", "Todo el día"];

const SOURCES = [
  ["Oficiales", ["INE · nota de prensa", "Ministerio de Economía"]],
  ["Información propia", ["El Mundo", "Expansión"]],
  ["Mismo teletipo", ["EFE", "Europa Press", "El País"]],
];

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

const VARIANTS = [
  {
    key: "a",
    name: "Solo en la ficha",
    idea: "la portada se lee como una columna; los márgenes aparecen dentro de una historia",
    text:
      "En la portada los márgenes están vacíos: la lista y el contador de la cabecera bastan para saber cuánto queda. En la ficha, el índice sirve para saltar a la historia siguiente y las fuentes se quedan a la derecha. La leyenda sale solo en la primera visita, como una nota que se cierra.",
    pros: ["La portada queda limpia y centrada, como en una tableta.", "El índice aparece justo donde se usa: para pasar de una historia a otra."],
    cons: ["En la portada se pierde el mapa de lo leído; solo queda el contador.", "En pantallas muy anchas la columna puede verse aislada."],
  },
  {
    key: "b",
    name: "Plegado",
    idea: "el índice se reduce a sus puntos de progreso y se despliega al pasar el ratón",
    text:
      "A la izquierda solo quedan cinco puntos, uno por historia, que se rellenan al leer: el contador en forma gráfica, casi invisible. Al pasar el ratón o al enfocarlo con el teclado se despliegan los titulares. La leyenda pasa a ser un enlace discreto «¿Qué es lo subrayado?»; en la primera visita, además, sale abierta una vez.",
    pros: ["Conserva la sensación de progreso sin texto en el margen.", "Funciona igual en portada y ficha: un solo patrón que aprender."],
    cons: ["Los puntos sin texto pueden no entenderse al principio.", "Depende del ratón; en pantallas táctiles grandes hay que tocar."],
  },
  {
    key: "c",
    name: "Aparece al desplazar",
    idea: "arriba del todo no hay márgenes; el índice llega cuando ya estás leyendo",
    text:
      "Al abrir la portada solo se ve la columna. Cuando pasas la noticia principal, el índice aparece a la izquierda con un fundido y se queda mientras lees. La leyenda no está en el margen: se explica en contexto, junto a la primera cita subrayada que ves, y solo la primera vez.",
    pros: ["Primera impresión limpia; el índice llega cuando aporta.", "La explicación del subrayado aparece justo donde hace falta."],
    cons: ["Algo que aparece solo puede distraer si no es muy sutil.", "La leyenda completa de estados ya no está siempre a mano (queda en «Cómo se elabora»)."],
  },
];

let visit = "first";
const dismissed = new Set(); // legend closed, per variant (prototype only)

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function header(pending) {
  const nav = SECTIONS.map((s, i) => `<span class="dk-nav-item${i === 0 ? " is-active" : ""}">${s}</span>`).join("");
  return `
    <header class="dk-header">
      <div class="dk-header-row">
        <span class="wm wm-d dk-wm"><span class="wm-text">cerocero</span></span>
        <nav class="dk-nav" aria-label="Secciones">${nav}</nav>
        <div class="dk-header-end">
          <span class="m-pending tabular" data-pending>${pending === 0 ? "Al día" : `${pending} pendientes`}</span>
          <span class="dk-link">Cómo se elabora</span>
        </div>
      </div>
    </header>`;
}

function railFull({ current = -1, read = -1 } = {}) {
  const items = STORIES.map(
    (s, i) => `
      <li class="${i <= read ? "is-read" : ""}${i === current ? " is-current" : ""}" data-rail-item>
        <span class="dk-rail-dot" aria-hidden="true"></span>${s.short}
      </li>`
  ).join("");
  return `
    <div class="dk-rail-inner">
      <p class="dk-rail-title">Lo importante</p>
      <ol class="dk-rail-list">${items}</ol>
      <p class="dk-rail-foot tabular" data-rail-foot>${STORIES.length - read - 1} por leer</p>
    </div>`;
}

function railDots({ current = -1, read = -1 } = {}) {
  const dots = STORIES.map(
    (s, i) =>
      `<li class="${i <= read ? "is-read" : ""}${i === current ? " is-current" : ""}" data-rail-item><span class="dk-rail-dot" aria-hidden="true"></span><span class="mg-dot-label">${s.short}</span></li>`
  ).join("");
  return `
    <div class="mg-dots" tabindex="0" aria-label="Índice de Lo importante">
      <ol class="mg-dots-list dk-rail-list">${dots}</ol>
      <p class="mg-dots-foot tabular" data-rail-foot>${STORIES.length - read - 1}</p>
    </div>`;
}

function legendCard(key) {
  if (dismissed.has(key)) return "";
  return `
    <div class="mg-legend" data-legend="${key}">
      <button type="button" class="mg-close" data-dismiss="${key}" aria-label="Cerrar la explicación">×</button>
      <p class="dk-aside-title">Cómo leer cerocero</p>
      <p class="dk-aside-text"><mark class="dk-mark">Lo subrayado</mark> es el fragmento literal del documento original, enlazado.</p>
      <ul class="dk-legend">
        <li style="--state:#146c4a">Confirmado: lo documentan varias fuentes</li>
        <li style="--state:#1f47b8">Según: lo afirma alguien, atribuido</li>
        <li style="--state:#9a5800">En disputa: las fuentes discrepan</li>
        <li style="--state:#6b7080">Abierto: nadie lo ha documentado aún</li>
      </ul>
      <p class="mg-legend-foot">Solo se muestra la primera vez. Siempre está en «Cómo se elabora».</p>
    </div>`;
}

function legendLink(key, open) {
  return `
    <details class="mg-help"${open ? " open" : ""}>
      <summary>¿Qué es lo subrayado?</summary>
      <div class="mg-help-body">
        <p class="dk-aside-text"><mark class="dk-mark">Lo subrayado</mark> es el fragmento literal del documento original, enlazado.</p>
        <ul class="dk-legend">
          <li style="--state:#146c4a">Confirmado</li>
          <li style="--state:#1f47b8">Según</li>
          <li style="--state:#9a5800">En disputa</li>
          <li style="--state:#6b7080">Abierto</li>
        </ul>
      </div>
    </details>`;
}

function sourcesAside() {
  const groups = SOURCES.map(
    ([title, list]) => `
      <p class="dk-aside-sub">${title}</p>
      <ul class="dk-sources">${list.map((x) => `<li><a href="#">${x}</a></li>`).join("")}</ul>`
  ).join("");
  return `
    <div class="dk-aside-inner">
      <p class="dk-aside-title tabular">7 fuentes · 3 orígenes independientes</p>
      ${groups}
    </div>`;
}

function frontColumn() {
  const [lead, ...rest] = STORIES;
  return `
    <section class="dk-alerts" aria-label="Avisos">
      <p><strong>Aviso</strong> AEMET mantiene el aviso rojo por lluvias en el litoral de Valencia hasta las 22:00</p>
    </section>
    <article class="dk-lead" data-story>
      <img src="${lead.image}" alt="${lead.alt}" />
      <h2>${lead.headline}</h2>
      <p>${lead.summary}</p>
      <p class="m-meta">${lead.meta}</p>
    </article>
    ${rest
      .map(
        (s) => `
      <article class="dk-item" data-story>
        <h3>${s.headline}</h3>
        <p>${s.summary}</p>
        <p class="m-meta">${s.meta}</p>
      </article>`
      )
      .join("")}
    <div class="m-end m-end-e dk-end">
      <span class="m-end-zero-e tabular">«0»</span>
      <p>pendientes</p>
      <small>Estás al día. Próxima edición hacia las 20:00.</small>
    </div>`;
}

function storyColumn({ contextNote = false, noteKey = "" } = {}) {
  const s = STORIES[1];
  const claims = CLAIMS.map((c, i) => {
    const note =
      contextNote && i === 0 && !dismissed.has(noteKey)
        ? `<div class="mg-context" data-legend="${noteKey}">
             <p><strong>Lo subrayado</strong> es el fragmento literal del documento original. Si no aparece en el documento, la afirmación no se publica.</p>
             <button type="button" data-dismiss="${noteKey}">Entendido</button>
           </div>`
        : "";
    const evidence = c.quote
      ? `<blockquote><mark>«${c.quote}»</mark><cite><a href="#">${c.source} · documento original</a></cite></blockquote>${note}`
      : `<p class="m-meta">Ninguna fuente lo ha documentado todavía.</p>`;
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
    <p class="dk-story-summary">${s.summary}</p>
    <p class="m-meta">Economía · Actualizado 19:42</p>
    ${claims}`;
}

function page({ left = "", center, right = "", leftClass = "", rightClass = "" }) {
  return `
    <div class="dk-grid">
      <aside class="dk-rail ${leftClass}">${left}</aside>
      <main class="dk-col">${center}</main>
      <aside class="dk-aside ${rightClass}">${right}</aside>
    </div>`;
}

function browser(url, body, label, kind) {
  return `
    <figure class="dk-figure">
      <div class="dk-browser" aria-label="${label}">
        <div class="dk-chrome">
          <span class="dk-lights" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="dk-url">${url}</span>
        </div>
        <div class="dk-screen mg-screen" data-kind="${kind}">${body}</div>
      </div>
      <figcaption>${label}</figcaption>
    </figure>`;
}

// ---------------------------------------------------------------------------
// Variants
// ---------------------------------------------------------------------------

function variantFrames(v) {
  const first = visit === "first";
  if (v.key === "a") {
    const front = header(5) + page({ center: frontColumn(), right: first ? legendCard("a") : "" });
    const story = header(3) + page({ left: railFull({ current: 1, read: 1 }), center: storyColumn(), right: sourcesAside() });
    return [front, story];
  }
  if (v.key === "b") {
    const front = header(5) + page({ left: railDots(), center: frontColumn(), right: legendLink("b", first && !dismissed.has("b")) });
    const story = header(3) + page({ left: railDots({ current: 1, read: 1 }), center: storyColumn(), right: sourcesAside() });
    return [front, story];
  }
  const front = header(5) + page({ left: railFull(), leftClass: "mg-reveal is-hidden", center: frontColumn() });
  const story =
    header(3) +
    page({
      left: railFull({ current: 1, read: 1 }),
      leftClass: "mg-reveal is-hidden",
      center: storyColumn({ contextNote: first, noteKey: "c" }),
      right: sourcesAside(),
    });
  return [front, story];
}

function variantSection(v) {
  const [front, story] = variantFrames(v);
  const visitLabel = visit === "first" ? "primera visita" : "visita habitual";
  return `
    <section class="prop p-e mg-variant" id="v-${v.key}" aria-labelledby="t-${v.key}">
      <div class="doc-shell prop-body">
        <div class="mg-intro">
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
        ${browser("cerocero.org", front, `Portada · ${visitLabel}`, "front")}
        ${browser("cerocero.org/#historia/ipc-noviembre", story, `Ficha · ${visitLabel}`, "story")}
      </div>
    </section>`;
}

// ---------------------------------------------------------------------------
// Behaviour
// ---------------------------------------------------------------------------

/** Front frames: stories scrolled past are read; the end clears the rest. Variant C reveals its rail. */
function wireScreen(screen) {
  const stories = [...screen.querySelectorAll("[data-story]")];
  const railItems = [...screen.querySelectorAll("[data-rail-item]")];
  const counter = screen.querySelector("[data-pending]");
  const foot = screen.querySelector("[data-rail-foot]");
  const reveal = screen.querySelector(".mg-reveal");
  const isFront = screen.dataset.kind === "front";
  const isDots = Boolean(screen.querySelector(".mg-dots"));

  const update = () => {
    if (reveal) reveal.classList.toggle("is-hidden", screen.scrollTop < 260);
    if (!isFront) return;
    const box = screen.getBoundingClientRect();
    const atEnd = screen.scrollTop >= screen.scrollHeight - screen.clientHeight - 4;
    const line = box.top + box.height * 0.35;
    let read = 0;
    stories.forEach((s, i) => {
      const isRead = atEnd || s.getBoundingClientRect().bottom < line;
      railItems[i]?.classList.toggle("is-read", isRead);
      if (isRead) read += 1;
    });
    const current = railItems.findIndex((li) => !li.classList.contains("is-read"));
    railItems.forEach((li, i) => li.classList.toggle("is-current", i === current));
    const pending = stories.length - read;
    counter.textContent = pending === 0 ? "Al día" : `${pending} pendiente${pending === 1 ? "" : "s"}`;
    counter.classList.toggle("is-zero", pending === 0);
    if (foot) foot.textContent = isDots ? String(pending) : pending === 0 ? "Estás al día" : `${pending} por leer`;
  };
  screen.addEventListener("scroll", update, { passive: true });
  update();
}

function render() {
  document.getElementById("mg-variants").innerHTML = VARIANTS.map(variantSection).join("");
  document.querySelectorAll(".mg-screen").forEach(wireScreen);
}

document.getElementById("mg-nav").innerHTML = VARIANTS.map((v) => `<a href="#v-${v.key}">${v.name}</a>`).join("");

document.addEventListener("click", (event) => {
  const toggle = event.target.closest("[data-visit]");
  if (toggle) {
    visit = toggle.dataset.visit;
    dismissed.clear();
    document.querySelectorAll("[data-visit]").forEach((b) => b.setAttribute("aria-checked", String(b === toggle)));
    const y = window.scrollY;
    render();
    window.scrollTo({ top: y, behavior: "instant" });
    return;
  }
  const close = event.target.closest("[data-dismiss]");
  if (close) {
    const key = close.dataset.dismiss;
    dismissed.add(key);
    document.querySelectorAll(`[data-legend="${key}"]`).forEach((el) => el.remove());
  }
});

render();

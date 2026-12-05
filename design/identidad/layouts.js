/* cerocero · Layout de secciones: tres formas de usar todo el ancho en Nacional. */

// ---------------------------------------------------------------------------
// Sample content
// ---------------------------------------------------------------------------

const NACIONAL = [
  {
    id: "reforma",
    short: "Reforma ferroviaria",
    headline: "El Congreso aprueba la reforma ferroviaria y obliga a Adif a publicar datos mensuales de incidencias",
    summary:
      "La norma exige desglosar retrasos, cancelaciones y causas técnicas por línea a partir de marzo. El Ministerio sostiene que reducirá las averías un 30%; los sindicatos cuestionan el presupuesto.",
    meta: "9 fuentes · 5 orígenes · 1 en disputa",
    image: "../assets/cercanias-lead.jpg",
    alt: "Tren de Cercanías llegando a una estación cubierta",
  },
  {
    id: "lluvias",
    short: "Aviso rojo en Valencia",
    headline: "AEMET amplía hasta las 23:00 el aviso rojo por lluvias intensas en el litoral de Valencia",
    summary: "Se esperan acumulados de hasta 180 litros por metro cuadrado en doce horas. La Generalitat ha suspendido las clases presenciales mañana en 14 municipios.",
    meta: "11 fuentes · 4 orígenes · 1 abierta",
    live: true,
  },
  {
    id: "vacunas",
    short: "Calendario de vacunación",
    headline: "Sanidad y las comunidades aprueban el calendario común de vacunación para 2027",
    summary: "Incluye la vacuna frente al virus respiratorio sincitial para mayores de 75 años en todo el territorio.",
    meta: "5 fuentes · 3 orígenes",
    image: "../assets/sanidad-centro.jpg",
    alt: "Vestíbulo de un centro de salud",
  },
  {
    id: "vivienda",
    short: "Fondos de vivienda",
    headline: "El Gobierno y las comunidades acuerdan repartir 1.200 millones para vivienda asequible",
    summary: "Dos comunidades votaron en contra del criterio de reparto, basado en población y precio medio del alquiler.",
    meta: "7 fuentes · 4 orígenes · 1 en disputa",
  },
  {
    id: "renfe",
    short: "Servicios mínimos en Cercanías",
    headline: "Transportes fija servicios mínimos del 75% para la huelga de mañana en Cercanías Madrid",
    summary: "Los sindicatos convocantes consideran abusivos los mínimos y anuncian un recurso.",
    meta: "6 fuentes · 3 orígenes · 1 en disputa",
  },
  {
    id: "hipotecas",
    short: "Supremo: gastos hipotecarios",
    headline: "El Tribunal Supremo fija doctrina sobre los plazos de devolución de gastos hipotecarios",
    summary: "El plazo de cinco años empieza a contar desde la sentencia que declara nula la cláusula.",
    meta: "6 fuentes · 2 orígenes",
  },
  {
    id: "boe",
    short: "Oposiciones del Estado",
    headline: "El BOE publica la convocatoria de 4.200 plazas de empleo público para la Administración del Estado",
    summary: "El plazo de inscripción se abre mañana y dura veinte días hábiles.",
    meta: "3 fuentes · 1 origen",
  },
  {
    id: "dgt",
    short: "Campaña de la DGT",
    headline: "La DGT inicia el lunes una campaña de vigilancia del transporte escolar en carreteras secundarias",
    summary: "Durará dos semanas y se centrará en la documentación de los vehículos y el uso del cinturón.",
    meta: "2 fuentes · 1 origen",
  },
  {
    id: "poblacion",
    short: "Población de España",
    headline: "La población de España supera los 49,3 millones, según la estadística continua del INE",
    summary: "El crecimiento se concentra en Madrid, Cataluña y la Comunitat Valenciana.",
    meta: "4 fuentes · 1 origen",
  },
];

const byId = Object.fromEntries(NACIONAL.map((s) => [s.id, s]));

const OPEN_QUESTIONS = [
  { state: ["En disputa", "#9a5800"], q: "¿Basta el presupuesto para renovar las subestaciones?", story: "reforma" },
  { state: ["Abierto", "#6b7080"], q: "¿Se ampliará el aviso rojo más allá de las 23:00?", story: "lluvias" },
  { state: ["En disputa", "#9a5800"], q: "¿Es proporcional el criterio de reparto de los fondos de vivienda?", story: "vivienda" },
  { state: ["En disputa", "#9a5800"], q: "¿Son abusivos los servicios mínimos del 75%?", story: "renfe" },
  { state: ["Abierto", "#6b7080"], q: "¿Qué trenes concretos quedan fuera de los mínimos?", story: "renfe" },
];

const TIMELINE = [
  { time: "19:42", story: "lluvias", text: "AEMET amplía el aviso rojo hasta las 23:00.", source: "AEMET", live: true },
  { time: "19:15", story: "renfe", text: "Renfe publica la lista de trenes garantizados.", source: "Renfe" },
  { time: "18:50", story: "lluvias", text: "La Generalitat suspende las clases presenciales en 14 municipios.", source: "Generalitat Valenciana" },
  { time: "18:30", story: "reforma", text: "Adif detalla el calendario de sus primeros informes mensuales.", source: "Adif" },
  { time: "17:55", story: "vivienda", text: "Dos comunidades votan en contra del criterio de reparto.", source: "Ministerio de Vivienda" },
  { time: "17:10", story: "vacunas", text: "Sanidad publica el calendario completo.", source: "Ministerio de Sanidad" },
  { time: "16:40", story: "hipotecas", text: "El Supremo difunde la sentencia íntegra.", source: "CGPJ" },
  { time: "15:20", story: "boe", text: "El BOE publica la convocatoria.", source: "BOE" },
  { time: "13:05", story: "poblacion", text: "El INE publica la estadística continua de población.", source: "INE" },
  { time: "11:30", story: "dgt", text: "La DGT anuncia la campaña.", source: "DGT" },
];

// Stories with news today that do not make the top of the section
const REST_OF_DAY = [
  { time: "14:10", headline: "El Consejo de Ministros aprueba el anteproyecto de ley de apoyo a las familias" },
  { time: "13:20", headline: "Madrid activa el protocolo de contaminación en su primer escenario" },
  { time: "12:45", headline: "Interior prevé 3,2 millones de desplazamientos por carretera en el puente" },
  { time: "11:05", headline: "Correos amplía el horario de sus oficinas durante diciembre" },
  { time: "09:40", headline: "La A-7 cierra por obras nocturnas en Málaga hasta el viernes" },
  { time: "08:15", headline: "El CIS publica su barómetro de diciembre" },
];

const FRONT = [
  { headline: "El Congreso aprueba la reforma ferroviaria y obliga a Adif a publicar datos mensuales de incidencias", summary: NACIONAL[0].summary, meta: "Nacional · 9 fuentes · 1 cuestión abierta", image: NACIONAL[0].image, alt: NACIONAL[0].alt },
  { headline: "El IPC se modera al 2,4% en noviembre por el abaratamiento de la electricidad", summary: "Es la tasa más baja desde la primavera. La subyacente se mantiene en el 2,2%.", meta: "Economía · 7 fuentes · 1 cuestión abierta" },
  { headline: "La Comisión Europea abre una investigación sobre el acceso a datos para investigadores", summary: "El expediente afecta a tres plataformas; la Comisión y las empresas discrepan sobre el alcance de la obligación.", meta: "Internacional · 8 fuentes · 1 cuestión en disputa" },
  { headline: NACIONAL[2].headline, summary: NACIONAL[2].summary, meta: "Nacional · 5 fuentes · 3 orígenes independientes" },
  { headline: NACIONAL[5].headline, summary: NACIONAL[5].summary, meta: "Nacional · 6 fuentes" },
];

const SECTIONS = ["Lo importante", "Nacional", "Internacional", "Economía", "Tecnología", "Ciencia", "Cultura", "Todo el día"];

const VARIANTS = [
  {
    key: "diario",
    name: "Diario",
    idea: "tres columnas, como la página de sección de un periódico",
    text:
      "En el centro, la noticia principal con foto y dos más. A la izquierda, las siguientes historias de la sección, solo titular y entradilla. A la derecha, un módulo propio de cerocero: las cuestiones abiertas y en disputa de toda la sección, cada una enlazada a su ficha, y debajo lo último de hoy. Filetes verticales entre columnas.",
    pros: ["Muy reconocible: se lee como un periódico.", "«Cuestiones abiertas» convierte el método en contenido: qué no se sabe todavía en Nacional."],
    cons: ["Tres columnas de texto exigen más esfuerzo de lectura.", "Con pocas noticias en la sección, la izquierda puede quedar corta."],
  },
  {
    key: "rejilla",
    name: "Rejilla",
    idea: "mosaico a todo el ancho, sin laterales fijos",
    text:
      "La sección se compone por bloques: la principal ocupa dos tercios con foto grande y a su lado dos historias apiladas; debajo, filas de tres. Al final, el resto del día en una lista compacta de tres columnas y el cierre «Estás al día en Nacional». No hay márgenes: todo el ancho es contenido.",
    pros: ["Aprovecha todo el ancho y da jerarquía visual clara.", "Escala bien: más noticias son más filas, y la portada sigue siendo finita."],
    cons: ["Se parece más a otros medios digitales; menos propio.", "Las filas de tres piden historias de peso parecido."],
  },
  {
    key: "velocidades",
    name: "Dos velocidades",
    idea: "a la izquierda lo importante de la sección; a la derecha, hora a hora",
    text:
      "Una columna ancha con las historias de Nacional ordenadas por importancia, con foto la principal. A la derecha, fija mientras lees, la cronología de hoy en la sección: cada novedad con su hora, la historia a la que pertenece y la fuente que la documenta. Lo que está en directo se marca. Responde a la vez a «qué importa» y «qué acaba de pasar».",
    pros: ["Separa con claridad importancia y novedad, dos cosas que cerocero ya distingue.", "La cronología muestra que la web se actualiza sola, con fuente en cada línea."],
    cons: ["La cronología puede competir con la lectura si se mueve mucho.", "Con pocas novedades en el día, la derecha queda corta."],
  },
];

const tabs = { diario: "section", rejilla: "section", velocidades: "section" };

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

function header(active, showCounter = true) {
  const nav = SECTIONS.map((s, i) => `<span class="dk-nav-item${i === active ? " is-active" : ""}">${s}</span>`).join("");
  return `
    <header class="dk-header">
      <div class="dk-header-row">
        <span class="wm wm-d dk-wm"><span class="wm-text">cerocero</span></span>
        <nav class="dk-nav" aria-label="Secciones">${nav}</nav>
        <div class="dk-header-end">
          ${showCounter ? `<span class="m-pending tabular">5 pendientes</span>` : `<span class="m-pending ix-ghost" aria-hidden="true">&nbsp;</span>`}
          <span class="dk-link">Cómo se elabora</span>
        </div>
      </div>
    </header>`;
}

const live = (s) => (s.live ? `<span class="ly-live">En directo</span> ` : "");

function story(s, { size = "md", image = false, summary = true } = {}) {
  return `
    <article class="ly-story ly-${size}">
      ${image && s.image ? `<img src="${s.image}" alt="${s.alt}" />` : ""}
      <h3>${live(s)}${s.headline}</h3>
      ${summary ? `<p>${s.summary}</p>` : ""}
      <p class="m-meta">${s.meta}</p>
    </article>`;
}

function sectionTitle(n) {
  return `<p class="ly-section-title"><span>Nacional</span><span class="tabular">${n} historias hoy</span></p>`;
}

function sectionEnd() {
  return `
    <div class="ly-end">
      <p>Estás al día en Nacional</p>
      <small>9 historias con novedades en las últimas 24 horas · <a href="#">Volver a Lo importante</a></small>
    </div>`;
}

function openQuestions() {
  return `
    <section class="ly-module">
      <h4>Cuestiones abiertas en Nacional</h4>
      <p class="ly-module-intro">Lo que las fuentes aún no han resuelto o en lo que discrepan.</p>
      <ul class="ly-questions">
        ${OPEN_QUESTIONS.map(
          (q) => `
          <li style="--state:${q.state[1]}">
            <span class="ly-q-state">${q.state[0]}</span>
            <a href="#">${q.q}</a>
            <span class="ly-q-story">${byId[q.story].short}</span>
          </li>`
        ).join("")}
      </ul>
    </section>`;
}

function latest(n = 5) {
  return `
    <section class="ly-module">
      <h4>Lo último</h4>
      <ol class="ly-latest">
        ${TIMELINE.slice(0, n)
          .map((t) => `<li><time class="tabular">${t.time}</time><span>${byId[t.story].short}: ${t.text}</span></li>`)
          .join("")}
      </ol>
    </section>`;
}

// ---------------------------------------------------------------------------
// Layouts for Nacional
// ---------------------------------------------------------------------------

function diario() {
  const [lead, lluvias, vacunas, ...rest] = NACIONAL;
  return `
    <div class="ly-wrap">
      ${sectionTitle(NACIONAL.length)}
      <div class="ly-diario">
        <div class="ly-col ly-col-left">
          ${rest.map((s) => story(s, { size: "sm" })).join("")}
        </div>
        <div class="ly-col ly-col-center">
          ${story(lead, { size: "lg", image: true })}
          ${story(lluvias, { size: "md" })}
          ${story(vacunas, { size: "md", image: true })}
        </div>
        <div class="ly-col ly-col-right">
          ${openQuestions()}
          ${latest(4)}
        </div>
      </div>
      ${sectionEnd()}
    </div>`;
}

function rejilla() {
  const [lead, lluvias, vacunas, vivienda, renfe, hipotecas, boe, dgt, poblacion] = NACIONAL;
  return `
    <div class="ly-wrap">
      ${sectionTitle(NACIONAL.length)}
      <div class="ly-row ly-row-hero">
        <div class="ly-hero">${story(lead, { size: "xl", image: true })}</div>
        <div class="ly-hero-side">
          ${story(lluvias, { size: "md" })}
          ${story(vacunas, { size: "md", image: true, summary: false })}
        </div>
      </div>
      <div class="ly-row ly-row-3">
        ${[vivienda, renfe, hipotecas].map((s) => story(s, { size: "md" })).join("")}
      </div>
      <div class="ly-row ly-row-3">
        ${[boe, dgt, poblacion].map((s) => story(s, { size: "sm" })).join("")}
      </div>
      <section class="ly-rest">
        <h4>El resto del día en Nacional</h4>
        <ol class="ly-rest-list">
          ${REST_OF_DAY.map((r) => `<li><time class="tabular">${r.time}</time><span>${r.headline}</span></li>`).join("")}
        </ol>
      </section>
      ${sectionEnd()}
    </div>`;
}

function velocidades() {
  const [lead, ...rest] = NACIONAL;
  return `
    <div class="ly-wrap">
      <div class="ly-speeds">
        <div class="ly-main">
          ${sectionTitle(NACIONAL.length)}
          ${story(lead, { size: "lg", image: true })}
          ${rest.slice(0, 6).map((s) => story(s, { size: "md" })).join("")}
          ${sectionEnd()}
        </div>
        <aside class="ly-clock">
          <div class="ly-clock-head">
            <h4>Nacional, hora a hora</h4>
            <p>Hoy · última novedad a las 19:42</p>
          </div>
          <ol class="ly-timeline">
            ${TIMELINE.map(
              (t) => `
              <li class="${t.live ? "is-live" : ""}">
                <time class="tabular">${t.time}</time>
                <div>
                  <strong>${t.live ? `<span class="ly-live">En directo</span> ` : ""}${byId[t.story].short}</strong>
                  <p>${t.text}</p>
                  <a href="#">${t.source}</a>
                </div>
              </li>`
            ).join("")}
          </ol>
        </aside>
      </div>
    </div>`;
}

// «Lo importante»: the chosen countdown layout, identical in every design
function front() {
  return `
    <div class="dk-grid">
      <aside class="dk-rail"><div class="ix-count"><span class="ix-count-n tabular" data-count>«5»</span><span class="ix-count-label" data-count-label>pendientes en Lo importante</span></div></aside>
      <main class="dk-col">
        <p class="ix-edition">Edición de las 19:30 · hace 4 min</p>
        ${FRONT.map(
          (s, i) =>
            i === 0
              ? `<article class="dk-lead" data-story><img src="${s.image}" alt="${s.alt}" /><h2>${s.headline}</h2><p>${s.summary}</p><p class="m-meta">${s.meta}</p></article>`
              : `<article class="dk-item" data-story><h3>${s.headline}</h3><p>${s.summary}</p><p class="m-meta">${s.meta}</p></article>`
        ).join("")}
        <div class="m-end m-end-e dk-end">
          <span class="m-end-zero-e tabular">«0»</span>
          <p>pendientes</p>
          <small>Estás al día. Próxima edición hacia las 20:00.</small>
        </div>
      </main>
      <aside class="dk-aside"></aside>
    </div>`;
}

const LAYOUTS = { diario, rejilla, velocidades };

// ---------------------------------------------------------------------------
// Frames
// ---------------------------------------------------------------------------

function frame(v) {
  const view = tabs[v.key];
  const buttons = [
    ["section", "Nacional"],
    ["front", "Lo importante"],
  ]
    .map(([id, label]) => `<button type="button" role="tab" aria-selected="${id === view}" data-variant="${v.key}" data-view="${id}">${label}</button>`)
    .join("");
  const bodyHtml = view === "front" ? header(0, false) + front() : header(1) + LAYOUTS[v.key]();
  return `
    <div class="ix-tabs" role="tablist" aria-label="Vista">${buttons}</div>
    <div class="dk-browser">
      <div class="dk-chrome">
        <span class="dk-lights" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="dk-url">${view === "front" ? "cerocero.org" : "cerocero.org/#seccion/nacional"}</span>
      </div>
      <div class="dk-screen ly-screen" data-view="${view}">${bodyHtml}</div>
    </div>`;
}

function section(v) {
  return `
    <section class="prop p-e ly-variant" id="v-${v.key}" aria-labelledby="t-${v.key}">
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
        <div class="ly-frame" data-frame="${v.key}">${frame(v)}</div>
      </div>
    </section>`;
}

/** Countdown in «Lo importante»: stories scrolled past are read; the end reaches «0». */
function wire(screen) {
  if (screen.dataset.view !== "front") return;
  const stories = [...screen.querySelectorAll("[data-story]")];
  const count = screen.querySelector("[data-count]");
  const label = screen.querySelector("[data-count-label]");
  const update = () => {
    const box = screen.getBoundingClientRect();
    const atEnd = screen.scrollTop >= screen.scrollHeight - screen.clientHeight - 4;
    const line = box.top + box.height * 0.35;
    const pending = stories.filter((s) => !(atEnd || s.getBoundingClientRect().bottom < line)).length;
    count.textContent = `«${pending}»`;
    label.textContent = pending === 0 ? "Estás al día" : `pendiente${pending === 1 ? "" : "s"} en Lo importante`;
  };
  screen.addEventListener("scroll", update, { passive: true });
  update();
}

document.getElementById("ly-nav").innerHTML = VARIANTS.map((v) => `<a href="#v-${v.key}">${v.name}</a>`).join("");
document.getElementById("ly-variants").innerHTML = VARIANTS.map(section).join("");

document.addEventListener("click", (event) => {
  const tab = event.target.closest("[role='tab'][data-variant]");
  if (!tab) return;
  tabs[tab.dataset.variant] = tab.dataset.view;
  const holder = document.querySelector(`[data-frame="${tab.dataset.variant}"]`);
  holder.innerHTML = frame(VARIANTS.find((v) => v.key === tab.dataset.variant));
  wire(holder.querySelector(".ly-screen"));
});

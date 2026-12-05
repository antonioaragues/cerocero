/* cerocero · Identidad visual: cuatro propuestas con el mismo contenido de ejemplo. */

// ---------------------------------------------------------------------------
// Icons (pure paths, no fonts, so they render the same everywhere)
// ---------------------------------------------------------------------------

const zeroPair = (cx, cy, rx, ry, irx, iry, fill) =>
  `<path fill="${fill}" fill-rule="evenodd" d="M${cx} ${cy - ry}a${rx} ${ry} 0 1 0 0.01 0ZM${cx} ${cy - iry}a${irx} ${iry} 0 1 1 -0.01 0Z"/>`;

const ICONS = {
  a: `<svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
      <rect width="512" height="512" fill="#121413"/>
      <rect x="96" y="112" width="320" height="6" fill="#f9f9f7"/>
      <rect x="96" y="126" width="320" height="2" fill="#f9f9f7"/>
      ${zeroPair(178, 266, 64, 104, 36, 88, "#f9f9f7")}
      ${zeroPair(334, 266, 64, 104, 36, 88, "#f9f9f7")}
      <rect x="96" y="402" width="320" height="2" fill="#f9f9f7"/>
    </svg>`,
  b: `<svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
      <rect width="512" height="512" fill="#16181d"/>
      <ellipse cx="240" cy="282" rx="104" ry="138" fill="none" stroke="#ffffff" stroke-width="50"/>
      <circle cx="368" cy="146" r="66" fill="#16181d"/>
      <circle cx="368" cy="146" r="46" fill="#1fb47a"/>
    </svg>`,
  c: `<svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
      <rect width="512" height="512" fill="#1b3fbf"/>
      <g stroke="#ffffff" stroke-opacity="0.18" stroke-width="2">
        <path d="M0 128H512M0 192H512M0 256H512M0 320H512M0 384H512M128 0V512M192 0V512M256 0V512M320 0V512M384 0V512"/>
      </g>
      <path d="M160 108V352H404" fill="none" stroke="#ffffff" stroke-width="22" stroke-linecap="square"/>
      <circle cx="160" cy="352" r="46" fill="#ffffff"/>
    </svg>`,
  d: `<svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
      <rect width="512" height="512" fill="#ffd84a"/>
      <g fill="none" stroke="#10172a" stroke-width="20" stroke-linecap="round" stroke-linejoin="round">
        <path d="M112 216L76 256L112 296M150 216L114 256L150 296"/>
        <path d="M362 216L398 256L362 296M400 216L436 256L400 296"/>
      </g>
      ${zeroPair(212, 256, 42, 68, 20, 53, "#10172a")}
      ${zeroPair(300, 256, 42, 68, 20, 53, "#10172a")}
    </svg>`,
};
ICONS.e = ICONS.d;

// ---------------------------------------------------------------------------
// Proposals
// ---------------------------------------------------------------------------

const PROPOSALS = [
  {
    key: "a",
    name: "Cabecera",
    idea: "cerocero como cabecera de periódico de referencia",
    pitch:
      "La evolución natural de lo que ya existe. Un logotipo de diario serio, con la doble regla de las mancheteras, que transmite oficio y calma. Es la que menos llama la atención y la que antes inspira confianza.",
    palette: [
      ["Papel", "#f9f9f7", "Fondo"],
      ["Tinta", "#121413", "Texto"],
      ["Marino", "#19385a", "Acento y enlaces"],
      ["Gris", "#5d625f", "Texto secundario"],
      ["Regla", "#dcded8", "Separadores"],
      ["Carmesí", "#8c1d24", "Solo avisos"],
    ],
    states: ["#165b3c", "#19385a", "#8a4b08", "#6b706c"],
    type: [
      ["Newsreader", "Logotipo y titulares", "display"],
      ["IBM Plex Sans", "Interfaz y texto", "text"],
    ],
    pros: ["Coherente con el diseño actual: el cambio es casi gratis.", "Lectura larga cómoda; se siente periodismo."],
    cons: ["Se parece a muchos diarios; poco memorable.", "No cuenta nada del método (verificación, portada finita)."],
  },
  {
    key: "b",
    name: "Al día",
    idea: "cero pendientes: la portada se acaba y quedas al día",
    pitch:
      "Toma la promesa más diferencial del producto, la portada finita, y la convierte en marca. El icono es un contador de avisos que marca cero. La interfaz es limpia y de producto digital, y el momento clave es el final de la portada: 0 pendientes.",
    palette: [
      ["Blanco", "#ffffff", "Fondo"],
      ["Grafito", "#16181d", "Texto"],
      ["Verde al día", "#0f7b55", "Acento: novedades y final"],
      ["Gris", "#5b616e", "Texto secundario"],
      ["Línea", "#e4e6ea", "Separadores"],
      ["Rojo", "#c0362c", "Solo avisos"],
    ],
    states: ["#0f7b55", "#2f5fb3", "#a35c00", "#6b7280"],
    type: [
      ["Geist", "Una sola familia para todo, con cifras tabulares", "display"],
    ],
    pros: ["Muy memorable y fácil de explicar: «cuando llegas a cero, estás al día».", "Funciona bien como app instalable y en notificaciones."],
    cons: ["Más cerca de una app de productividad que de un medio.", "El verde compite con «Confirmado»; hay que vigilarlo."],
  },
  {
    key: "c",
    name: "Origen",
    idea: "el punto (0,0): todo parte de la fuente original",
    pitch:
      "El nombre como coordenada. El origen es el punto desde el que se mide todo, igual que cada afirmación se mide contra su documento original. Ejes, cuadrícula de papel milimetrado y un azul de plano técnico: precisión antes que opinión.",
    palette: [
      ["Papel frío", "#f4f6f9", "Fondo"],
      ["Tinta", "#0d1321", "Texto"],
      ["Azul origen", "#1b3fbf", "Acento y marca"],
      ["Gris", "#556070", "Texto secundario"],
      ["Cuadrícula", "#d6dde6", "Separadores y retícula"],
      ["Rojo", "#b42318", "Solo avisos"],
    ],
    states: ["#12715a", "#1b3fbf", "#9a5b00", "#6a7382"],
    type: [
      ["Schibsted Grotesk", "Una sola familia, diseñada para un grupo de prensa", "display"],
    ],
    pros: ["Concepto propio que nadie usa en noticias.", "El símbolo es simple y se reconoce a 16 px."],
    cons: ["Puede leerse frío o técnico.", "La metáfora necesita una línea de explicación al principio."],
  },
  {
    key: "d",
    name: "Literal",
    idea: "«cerocero»: lo que se publica va entre comillas, con su cita",
    pitch:
      "La marca es la cita literal. Las comillas españolas encierran los dos ceros y el amarillo de rotulador es el mismo que subraya, dentro de cada ficha, el fragmento exacto del documento original. Identidad y método son la misma cosa.",
    palette: [
      ["Papel", "#fbfbf8", "Fondo"],
      ["Tinta", "#10172a", "Texto y marca"],
      ["Rotulador", "#ffd84a", "Solo citas literales"],
      ["Azul enlace", "#1f47b8", "Enlaces a la fuente"],
      ["Gris", "#586174", "Texto secundario"],
      ["Rojo", "#b3261e", "Solo avisos"],
    ],
    states: ["#146c4a", "#1f47b8", "#9a5800", "#6b7080"],
    type: [
      ["Source Serif 4", "Logotipo y titulares", "display"],
      ["Public Sans", "Interfaz y texto", "text"],
    ],
    pros: ["Explica el método sin palabras: lo amarillo está comprobado.", "Muy reconocible; el subrayado es un recurso propio."],
    cons: ["El amarillo exige disciplina: si se usa como decoración, pierde su significado.", "Mantener el contraste del amarillo en modo oscuro."],
  },
  {
    key: "e",
    look: "d",
    name: "Mezcla: Literal + Al día",
    idea: "la marca es la cita; la experiencia termina en «0» pendientes",
    pitch:
      "Toda la identidad de Literal: comillas, rotulador amarillo solo para citas, serif para titulares. De Al día toma el contador. La cabecera dice cuántas historias te quedan; baja mientras lees y al final de la portada llega a «0». Desplaza la portada del primer móvil para verlo.",
    palette: [
      ["Papel", "#fbfbf8", "Fondo"],
      ["Tinta", "#10172a", "Texto, marca y contador"],
      ["Rotulador", "#ffd84a", "Solo citas literales (y el logotipo)"],
      ["Azul enlace", "#1f47b8", "Enlaces a la fuente"],
      ["Gris", "#586174", "Texto secundario"],
      ["Rojo", "#b3261e", "Solo avisos"],
    ],
    states: ["#146c4a", "#1f47b8", "#9a5800", "#6b7080"],
    type: [
      ["Source Serif 4", "Logotipo, titulares y el «0» final", "display"],
      ["Public Sans", "Interfaz, texto y contador (cifras tabulares)", "text"],
    ],
    pros: [
      "Une las dos promesas del producto: lo que lees está comprobado y la portada se acaba.",
      "El contador no necesita color propio: es tinta, así el amarillo sigue reservado a las citas y el verde a «Confirmado».",
      "El «0» entre comillas cierra la portada con el mismo gesto que el logotipo.",
    ],
    cons: [
      "El contador debe ser honesto: solo cuenta historias de la portada, nunca secciones enteras.",
      "Hay que decidir qué pasa si llega una edición nueva mientras lees (el contador sube).",
    ],
    from: [
      ["Literal", "logotipo «cerocero», icono «00», amarillo para citas, Source Serif + Public Sans"],
      ["Al día", "contador de pendientes en la cabecera y el «0» como final de la portada"],
    ],
  },
];

const STATE_LABELS = ["Confirmado", "Según", "En disputa", "Abierto"];

// ---------------------------------------------------------------------------
// Sample content (shared by all proposals)
// ---------------------------------------------------------------------------

const LEAD = {
  headline: "El Congreso aprueba la reforma ferroviaria y obliga a Adif a publicar datos mensuales de incidencias",
  summary:
    "La norma exige desglosar retrasos, cancelaciones y causas técnicas por línea a partir de marzo. El Ministerio sostiene que reducirá las averías un 30%; los sindicatos cuestionan el presupuesto.",
  meta: "9 fuentes · 1 cuestión abierta",
};

const ITEMS = [
  { headline: "El IPC se modera al 2,4% en noviembre por el abaratamiento de la electricidad", meta: "7 fuentes · 1 cuestión abierta", isNew: true },
  { headline: "La Comisión Europea abre una investigación sobre el acceso a datos para investigadores", meta: "8 fuentes · 1 cuestión en disputa" },
  { headline: "Sanidad y las comunidades aprueban el calendario común de vacunación para 2027", meta: "5 fuentes · 3 orígenes independientes" },
  { headline: "El Tribunal Supremo fija doctrina sobre los plazos de devolución de gastos hipotecarios", meta: "6 fuentes" },
];

const CLAIMS = [
  {
    state: 0,
    text: "La inflación interanual bajó al 2,4% en noviembre, dos décimas menos que en octubre.",
    source: "INE",
    quote: "La tasa de variación anual del IPC general en el mes de noviembre se sitúa en el 2,4%",
  },
  {
    state: 1,
    text: "El Ministerio de Economía atribuye la moderación al abaratamiento de la electricidad.",
    source: "Ministerio de Economía",
    quote: "la bajada de los precios de la electricidad explica buena parte de la moderación",
  },
  { state: 3, text: "Si la bajada de la electricidad se mantendrá en diciembre.", source: null, quote: null },
];

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

function wordmark(p, size = "") {
  const look = p.look || p.key;
  const cls = `wm wm-${look} ${size}`;
  if (look === "a") return `<span class="${cls}"><span class="wm-text">cerocero</span></span>`;
  if (look === "b") return `<span class="${cls}"><span class="wm-text">cerocero</span><span class="wm-dot" aria-hidden="true"></span></span>`;
  if (look === "c")
    return `<span class="${cls}"><span class="wm-mark" aria-hidden="true">${ICONS.c}</span><span class="wm-text">cerocero</span></span>`;
  return `<span class="${cls}"><span class="wm-text">cerocero</span></span>`;
}

function header(p) {
  const chips = ["Lo importante", "Nacional", "Internacional", "Economía", "Ciencia"]
    .map((c, i) => `<span class="m-chip${i === 0 ? " is-active" : ""}">${c}</span>`)
    .join("");
  const right =
    p.key === "b"
      ? `<span class="m-count tabular">2 nuevas</span>`
      : p.key === "e"
        ? `<span class="m-pending tabular" data-pending>${ITEMS.length + 1} pendientes</span>`
        : `<span class="m-fresh tabular">Edición 19:30</span>`;
  return `
    <div class="m-header">
      <div class="m-header-row">${wordmark(p, "wm-app")}${right}</div>
      <div class="m-chips">${chips}</div>
    </div>`;
}

function endState(p) {
  if (p.key === "e")
    return `<div class="m-end m-end-e"><span class="m-end-zero-e tabular">«0»</span><p>pendientes</p><small>Estás al día. Próxima edición hacia las 20:00.</small></div>`;
  if (p.key === "b")
    return `<div class="m-end m-end-b"><span class="m-end-zero tabular">0</span><p>pendientes</p><small>Estás al día. Próxima edición hacia las 20:00.</small></div>`;
  if (p.key === "c")
    return `<div class="m-end m-end-c"><span class="m-end-axis" aria-hidden="true"></span><p>Estás al día</p><small>Próxima edición hacia las 20:00</small></div>`;
  if (p.key === "d")
    return `<div class="m-end m-end-d"><p>«Estás al día»</p><small>Próxima edición hacia las 20:00</small></div>`;
  return `<div class="m-end m-end-a"><p>Estás al día</p><small>Próxima edición hacia las 20:00</small></div>`;
}

function frontPhone(p) {
  const items = ITEMS.map(
    (it) => `
      <article class="m-item" data-story>
        <h3>${it.isNew ? `<span class="m-new">Nuevo</span> ` : ""}${it.headline}</h3>
        <p class="m-meta">${it.meta}</p>
      </article>`
  ).join("");
  return `
    <div class="phone" aria-label="Portada en ${p.name}">
      <div class="phone-screen">
        ${header(p)}
        <div class="m-body">
          <article class="m-lead" data-story>
            <h2>${LEAD.headline}</h2>
            <p>${LEAD.summary}</p>
            <p class="m-meta">${LEAD.meta}</p>
          </article>
          ${items}
          ${endState(p)}
        </div>
      </div>
    </div>`;
}

function storyPhone(p) {
  const groups = CLAIMS.map(
    (c) => `
      <section class="m-claim" style="--state:${p.states[c.state]}">
        <h4>${STATE_LABELS[c.state]}</h4>
        <p>${c.text}</p>
        ${
          c.quote
            ? `<blockquote><mark>«${c.quote}»</mark><cite><a href="#">${c.source} · documento original</a></cite></blockquote>`
            : `<p class="m-meta">Ninguna fuente lo ha documentado todavía</p>`
        }
      </section>`
  ).join("");
  return `
    <div class="phone" aria-label="Ficha en ${p.name}">
      <div class="phone-screen">
        ${header(p)}
        <div class="m-body">
          <p class="m-back">← Lo importante</p>
          <h2 class="m-story-title">${ITEMS[0].headline}</h2>
          <p class="m-meta">7 fuentes · 3 orígenes independientes · Actualizado 19:42</p>
          ${groups}
        </div>
      </div>
    </div>`;
}

function iconSizes(p) {
  return `
    <div class="icon-row">
      <span class="icon-tile icon-lg">${ICONS[p.key]}</span>
      <span class="icon-tile icon-md">${ICONS[p.key]}</span>
      <span class="icon-tile icon-sm">${ICONS[p.key]}</span>
      <span class="icon-fav">${ICONS[p.key]}</span>
      <span class="icon-fav icon-fav-16">${ICONS[p.key]}</span>
    </div>
    <div class="browser-tab"><span class="icon-fav">${ICONS[p.key]}</span>cerocero · Actualidad verificada</div>`;
}

function palette(p) {
  const swatches = p.palette
    .map(
      ([name, hex, use]) => `
      <li class="swatch">
        <span class="swatch-chip" style="background:${hex}"></span>
        <span class="swatch-name">${name}</span>
        <span class="swatch-hex tabular">${hex}</span>
        <span class="swatch-use">${use}</span>
      </li>`
    )
    .join("");
  const states = p.states
    .map((hex, i) => `<li><span class="state-dot" style="background:${hex}"></span>${STATE_LABELS[i]}</li>`)
    .join("");
  return `<ul class="swatches">${swatches}</ul><ul class="states" aria-label="Estados de las afirmaciones">${states}</ul>`;
}

function typeSpecimen(p) {
  return p.type
    .map(
      ([font, use, role]) => `
      <div class="type-row type-${role}">
        <span class="type-sample">Aa</span>
        <div>
          <p class="type-name">${font}</p>
          <p class="type-use">${use}</p>
        </div>
      </div>`
    )
    .join("");
}

function proposal(p) {
  return `
    <section class="prop p-${p.key}" id="p-${p.key}" aria-labelledby="t-${p.key}">
      <div class="stage">
        <div class="doc-shell stage-inner">
          <div class="stage-lockup">${wordmark(p, "wm-hero")}</div>
          <p class="stage-tag">Actualidad verificada</p>
        </div>
      </div>

      <div class="doc-shell prop-body">
        <div class="prop-intro">
          <h2 id="t-${p.key}">${p.name}</h2>
          <p class="prop-idea">${p.idea}</p>
          <p>${p.pitch}</p>
        </div>

        <div class="spec-grid">
          <div class="spec">
            <h3>Icono</h3>
            ${iconSizes(p)}
          </div>
          <div class="spec">
            <h3>Color</h3>
            ${palette(p)}
          </div>
          <div class="spec">
            <h3>Tipografía</h3>
            ${typeSpecimen(p)}
          </div>
        </div>

        <div class="phones">
          <figure>${frontPhone(p)}<figcaption>Portada y final de la lista</figcaption></figure>
          <figure>${storyPhone(p)}<figcaption>Ficha con afirmaciones y cita literal</figcaption></figure>
          <div class="verdict">
            ${p.from ? `<h3>Qué toma de cada una</h3><ul>${p.from.map(([n, x]) => `<li><strong>${n}:</strong> ${x}</li>`).join("")}</ul>` : ""}
            <h3>A favor</h3>
            <ul>${p.pros.map((x) => `<li>${x}</li>`).join("")}</ul>
            <h3>En contra</h3>
            <ul>${p.cons.map((x) => `<li>${x}</li>`).join("")}</ul>
          </div>
        </div>
      </div>
    </section>`;
}

function overviewCard(p) {
  return `
    <a class="ov-card p-${p.key}" href="#p-${p.key}">
      <span class="ov-stage">
        <span class="icon-tile icon-md">${ICONS[p.look || p.key]}</span>
        ${wordmark(p, "wm-ov")}
      </span>
      <span class="ov-text"><strong>${p.name}</strong><span>${p.idea}</span></span>
    </a>`;
}

document.getElementById("overview").innerHTML = PROPOSALS.map(overviewCard).join("");
document.getElementById("doc-nav").innerHTML = PROPOSALS.map((p) => `<a href="#p-${p.key}">${p.name}</a>`).join("");
document.getElementById("proposals").innerHTML = PROPOSALS.map(proposal).join("");

// Mix: the header counter goes down as stories scroll past, and reaches «0» at the end
document.querySelectorAll(".p-e .phone-screen").forEach((screen) => {
  const counter = screen.querySelector("[data-pending]");
  const stories = [...screen.querySelectorAll("[data-story]")];
  if (!counter || !stories.length) return;
  // Prototype: the counter follows scroll progress (the real app would mark each story as read)
  const update = () => {
    const max = screen.scrollHeight - screen.clientHeight;
    const progress = max > 0 ? screen.scrollTop / max : 1;
    const pending = progress > 0.97 ? 0 : Math.max(1, Math.ceil(stories.length * (1 - progress)));
    counter.textContent = pending === 0 ? "Al día" : `${pending} pendiente${pending === 1 ? "" : "s"}`;
    counter.classList.toggle("is-zero", pending === 0);
  };
  screen.addEventListener("scroll", update, { passive: true });
  update();
});

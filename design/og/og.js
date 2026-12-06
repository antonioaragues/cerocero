/**
 * cerocero · Imágenes de vista previa para redes (Open Graph / Twitter Card), 1200×630.
 *
 * Son imágenes propias de la marca, una genérica y una por sección: las fotos de las historias
 * son de los medios y no se usan como og:image (revisión legal pendiente, ROADMAP §1). El titular
 * y el resumen los muestra cada red junto a la imagen a partir de og:title y og:description.
 *
 * Se dibujan en un canvas con las tipografías de la web; `index.html` permite descargarlas.
 * El resultado se guarda en public/og/<slug>.png (ver src/http/share.ts).
 */

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

/** slug → rótulo. El slug coincide con el de las secciones de la PWA (#seccion/<slug>). */
export const OG_VARIANTS = [
  { slug: "portada", label: "Actualidad verificada" },
  { slug: "nacional", label: "Nacional" },
  { slug: "internacional", label: "Internacional" },
  { slug: "economia", label: "Economía" },
  { slug: "tecnologia", label: "Tecnología" },
  { slug: "ciencia", label: "Ciencia" },
  { slug: "cultura", label: "Cultura" },
];

const C = {
  paper: "#fbfbf8",
  paperSunk: "#f2f1ea",
  ink: "#10172a",
  inkSoft: "#2b3245",
  muted: "#586174",
  rule: "#e2e1d8",
  marker: "#ffd84a",
  states: [
    ["Confirmado", "#146c4a"],
    ["Según", "#1f47b8"],
    ["En disputa", "#9a5800"],
    ["Abierto", "#6b7080"],
  ],
};

const SERIF = '"Source Serif 4", Georgia, serif';
const SANS = '"Public Sans", -apple-system, "Segoe UI", sans-serif';

export async function loadOgFonts() {
  await Promise.all([
    document.fonts.load(`700 150px ${SERIF}`, "«cerocero»"),
    document.fonts.load(`400 36px ${SERIF}`, "Hechos"),
    document.fonts.load(`600 28px ${SANS}`, "Economía"),
    document.fonts.load(`500 24px ${SANS}`, "cerocero.org"),
  ]);
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** Text with letter-spacing (em), left-aligned at x; returns the drawn width. */
function spacedText(ctx, text, x, y, trackingEm, size) {
  const track = trackingEm * size;
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + track;
  }
  return cx - x - track;
}

function spacedWidth(ctx, text, trackingEm, size) {
  const track = trackingEm * size;
  let w = 0;
  for (const ch of text) w += ctx.measureText(ch).width + track;
  return w - track;
}

/**
 * Draws one variant on a 1200×630 canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {{ slug: string, label: string }} variant
 * @param {string} iconSrc URL of public/icon.svg
 */
export async function drawOgImage(canvas, variant, iconSrc = "/icon.svg") {
  canvas.width = OG_WIDTH;
  canvas.height = OG_HEIGHT;
  const ctx = canvas.getContext("2d");
  const left = 96;

  // Paper
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, OG_WIDTH, OG_HEIGHT);

  // Icon tile, top right
  const icon = await loadImage(iconSrc);
  const tile = 168;
  const tileX = OG_WIDTH - left - tile;
  const tileY = 84;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(tileX, tileY, tile, tile, tile * 0.225);
  ctx.clip();
  ctx.drawImage(icon, tileX, tileY, tile, tile);
  ctx.restore();

  // Section (or tagline) as kicker
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.muted;
  ctx.font = `600 30px ${SANS}`;
  ctx.fillText(variant.label, left, 128);
  ctx.fillStyle = C.ink;
  ctx.fillRect(left, 152, 56, 4);

  // «cerocero» on a marker stroke (same gesture as a verified quote, see .brand-word)
  const size = 156;
  const baseline = 320;
  ctx.font = `700 ${size}px ${SERIF}`;
  const word = "cerocero";
  ctx.font = `400 ${size}px ${SERIF}`;
  const openW = ctx.measureText("«").width;
  const closeW = ctx.measureText("»").width;
  ctx.font = `700 ${size}px ${SERIF}`;
  const wordW = spacedWidth(ctx, word, -0.04, size);
  const pad = 0.12 * size;
  const bandW = pad * 2 + openW + wordW + closeW + 0.04 * size;
  ctx.fillStyle = C.marker;
  ctx.fillRect(left - pad, baseline - 0.45 * size, bandW, 0.62 * size);

  ctx.fillStyle = C.ink;
  ctx.font = `400 ${size}px ${SERIF}`;
  ctx.fillText("«", left, baseline);
  ctx.font = `700 ${size}px ${SERIF}`;
  const after = spacedText(ctx, word, left + openW + 0.02 * size, baseline, -0.04, size);
  ctx.font = `400 ${size}px ${SERIF}`;
  ctx.fillText("»", left + openW + 0.04 * size + after, baseline);

  // Promise
  ctx.fillStyle = C.inkSoft;
  ctx.font = `400 38px ${SERIF}`;
  ctx.fillText("Hechos confirmados, declaraciones atribuidas", left, 412);
  ctx.fillText("y cuestiones abiertas, con cada afirmación", left, 460);
  ctx.fillText("enlazada a su fuente.", left, 508);

  // Footer: rule, domain and the four claim states
  ctx.fillStyle = C.rule;
  ctx.fillRect(left, 548, OG_WIDTH - left * 2, 2);
  ctx.textBaseline = "middle";
  ctx.font = `600 24px ${SANS}`;
  ctx.fillStyle = C.ink;
  ctx.fillText("cerocero.org", left, 588);

  ctx.font = `500 22px ${SANS}`;
  const gap = 30;
  const dot = 12;
  let x = OG_WIDTH - left;
  for (const [name, color] of [...C.states].reverse()) {
    const w = ctx.measureText(name).width;
    x -= w;
    ctx.fillStyle = C.muted;
    ctx.fillText(name, x, 588);
    x -= dot + 10;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x + dot / 2, 588, dot / 2, 0, Math.PI * 2);
    ctx.fill();
    x -= gap;
  }
}

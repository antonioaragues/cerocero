import { OG_VARIANTS, drawOgImage, loadOgFonts } from "./og.js";

async function main() {
  const grid = document.getElementById("grid");
  await loadOgFonts();
  for (const v of OG_VARIANTS) {
    const fig = document.createElement("figure");
    const canvas = document.createElement("canvas");
    canvas.dataset.slug = v.slug;
    await drawOgImage(canvas, v);
    const cap = document.createElement("figcaption");
    const a = document.createElement("a");
    a.textContent = `${v.slug}.png`;
    a.download = `${v.slug}.png`;
    a.href = canvas.toDataURL("image/png");
    cap.append(v.label, a);
    fig.append(canvas, cap);
    grid.append(fig);
  }
  document.body.dataset.ready = "1";
}

main();

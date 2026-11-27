import type { SectionLabel, SectionSlug } from "../types.ts";

export const SECTION_LABELS: Record<SectionSlug, SectionLabel> = {
  nacional: "Nacional",
  internacional: "Internacional",
  economia: "Economía",
  tecnologia: "Tecnología",
  ciencia: "Ciencia",
  cultura: "Cultura",
};

export function formatTimeMadrid(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "00:00";
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatDateMadrid(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const formatted = new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

/** Day + time when the moment is not today in Madrid (e.g. «ayer 22:15» → «26 nov · 22:15»). */
export function formatStampMadrid(isoString: string, nowIso: string): string {
  const dayKey = (iso: string) =>
    new Intl.DateTimeFormat("es-ES", {
      timeZone: "Europe/Madrid",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(iso));
  const time = formatTimeMadrid(isoString);
  if (Number.isNaN(new Date(isoString).getTime())) return time;
  if (dayKey(isoString) === dayKey(nowIso)) return time;
  const day = new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    day: "numeric",
    month: "short",
  })
    .format(new Date(isoString))
    .replace(".", "");
  return `${day} · ${time}`;
}

/**
 * Discreet front-page line (§4.3): «9 fuentes · 1 cuestión abierta» or «5 fuentes · 3 orígenes independientes».
 */
export function buildStoryMetaLine(row: {
  sources_count: number;
  independent_origins: number;
  open_questions_count: number;
  disputed_count: number;
}): string {
  const sources = Math.max(1, row.sources_count);
  const origins = Math.max(1, row.independent_origins);
  const srcPart = `${sources} ${sources === 1 ? "fuente" : "fuentes"}`;
  if (row.disputed_count > 0) {
    return `${srcPart} · ${row.disputed_count} ${
      row.disputed_count === 1 ? "cuestión en disputa" : "cuestiones en disputa"
    }`;
  }
  if (row.open_questions_count > 0) {
    return `${srcPart} · ${row.open_questions_count} ${
      row.open_questions_count === 1 ? "cuestión abierta" : "cuestiones abiertas"
    }`;
  }
  return `${srcPart} · ${origins} ${origins === 1 ? "origen independiente" : "orígenes independientes"}`;
}

/**
 * Parses the JSON a model returned. Some models wrap it in a ```json fence or add a sentence
 * around it even when asked for JSON only; this keeps the object and drops the rest.
 */
export function parseModelJson(content: string): unknown {
  const trimmed = content.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
    if (fenced?.[1]) return JSON.parse(fenced[1].trim());
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start !== -1 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error("La respuesta del modelo no es JSON válido");
  }
}

/** Instruction appended to the system prompt when the provider cannot enforce a JSON Schema. */
export function schemaInstruction(schemaName: string, jsonSchema: Record<string, unknown>): string {
  return `\n\nResponde únicamente con un objeto JSON válido («${schemaName}») que cumpla este JSON Schema, sin texto adicional:\n${JSON.stringify(jsonSchema)}`;
}

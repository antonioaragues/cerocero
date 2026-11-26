/**
 * Deterministic verbatim quote verification (§1.3 & §3.2).
 *
 * Every claim MUST link to an exact literal substring from the original ingested document
 * (kept in the source's original language for international outlets).
 * Normalization handles only typographic equivalence (Unicode NFC, curly/straight quotes,
 * guillemets spacing, non-breaking spaces, collapsed whitespace) — never semantic fuzzing.
 */

export function normalizeForLiteralMatch(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F«»]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/\u00A0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export interface LiteralVerificationResult {
  verified: boolean;
  reason?: string;
}

const MIN_QUOTE_LENGTH = 12;

export function verifyLiteralQuote(
  documentText: string,
  literalQuote: string
): LiteralVerificationResult {
  const normalizedQuote = normalizeForLiteralMatch(literalQuote);
  if (normalizedQuote.length < MIN_QUOTE_LENGTH) {
    return {
      verified: false,
      reason: `Fragmento demasiado corto (< ${MIN_QUOTE_LENGTH} caracteres)`,
    };
  }

  const normalizedDoc = normalizeForLiteralMatch(documentText);
  if (!normalizedDoc) {
    return {
      verified: false,
      reason: "Documento original vacío",
    };
  }

  if (normalizedDoc.includes(normalizedQuote)) {
    return { verified: true };
  }

  return {
    verified: false,
    reason: "El fragmento literal no aparece en el documento original",
  };
}

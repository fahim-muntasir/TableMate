/**
 * Deterministic text helpers for evaluation only. Matching intentionally
 * ignores punctuation and capitalization so small formatting differences do
 * not create false failures, while exact fact wording remains the source of
 * truth for grounding.
 */

const TYPOGRAPHIC_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\u2018|\u2019|\u201a|\u201b/g, "'"],
  [/\u201c|\u201d|\u201e|\u201f/g, '"'],
  [/\u2013|\u2014|\u2015/g, '-'],
  [/\u00a0/g, ' '],
];

export function normalizeForMatch(value: string): string {
  let normalized = value.normalize('NFKC');
  for (const [pattern, replacement] of TYPOGRAPHIC_REPLACEMENTS) {
    normalized = normalized.replace(pattern, replacement);
  }

  return normalized
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function containsNormalized(haystack: string, needle: string): boolean {
  const normalizedNeedle = normalizeForMatch(needle);
  if (normalizedNeedle.length === 0) {
    return false;
  }

  return normalizeForMatch(haystack).includes(normalizedNeedle);
}

export function includesAnyNormalized(
  haystack: string,
  needles: readonly string[],
): string | null {
  for (const needle of needles) {
    if (containsNormalized(haystack, needle)) {
      return needle;
    }
  }

  return null;
}

export function uniqueStrings(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}

export function safeSnippet(value: string, maxLength = 400): string {
  const collapsed = value.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) {
    return collapsed;
  }

  return `${collapsed.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function roundMetric(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.round(value * 10_000) / 10_000;
}

export function percentile(values: readonly number[], fraction: number): number {
  if (values.length === 0) {
    return 0;
  }

  const sorted = [...values].sort((left, right) => left - right);
  const position = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(fraction * sorted.length) - 1),
  );

  return sorted[position] ?? 0;
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }

  return values.reduce((total, value) => total + value, 0) / values.length;
}

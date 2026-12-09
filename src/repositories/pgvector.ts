/**
 * pgvector text serialization shared by the ingestion and retrieval
 * repositories. Values must already have been validated as finite numbers;
 * the resulting literal is always passed as a bound parameter and cast in SQL,
 * never interpolated into SQL text.
 */
export function toVectorLiteral(vector: readonly number[]): string {
  return `[${vector.map((value) => String(value)).join(',')}]`;
}

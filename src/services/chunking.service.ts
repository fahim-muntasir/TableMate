import type { ChunkingOptions } from '../domain/ingestion.js';

export interface TextChunk {
  readonly index: number;
  readonly content: string;
}

/**
 * Canonicalizes formatting before chunking and hashing. Paragraph breaks are
 * preserved; runs of blank lines collapse to one; line-level indentation and
 * whitespace-only differences do not force a re-embedding.
 */
export function normalizeKnowledgeContent(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function hardSplit(text: string, maxCharacters: number): string[] {
  const parts: string[] = [];
  let rest = text;

  while (rest.length > maxCharacters) {
    let cut = rest.lastIndexOf(' ', maxCharacters);
    if (cut < Math.floor(maxCharacters / 2)) {
      cut = maxCharacters;
    }

    const head = rest.slice(0, cut).trim();
    if (head.length > 0) {
      parts.push(head);
    }
    rest = rest.slice(cut).trim();
  }

  if (rest.length > 0) {
    parts.push(rest);
  }

  return parts;
}

/** Splits an oversized paragraph at sentence boundaries, then hard-wraps. */
function splitOversizedBlock(
  block: string,
  maxCharacters: number,
): readonly string[] {
  if (block.length <= maxCharacters) {
    return [block];
  }

  const sentences = block
    .split(/(?<=[.!?])\s+/u)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);

  if (sentences.length === 0) {
    return hardSplit(block, maxCharacters);
  }

  const pieces: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    const parts =
      sentence.length > maxCharacters
        ? hardSplit(sentence, maxCharacters)
        : [sentence];

    for (const part of parts) {
      if (current.length === 0) {
        current = part;
        continue;
      }

      if (current.length + 1 + part.length <= maxCharacters) {
        current = `${current} ${part}`;
        continue;
      }

      pieces.push(current);
      current = part;
    }
  }

  if (current.length > 0) {
    pieces.push(current);
  }

  return pieces;
}

/**
 * Returns the trailing text of a chunk that should lead the next chunk. The
 * cut is moved to a word boundary so overlap never begins mid-word.
 */
function overlapTail(text: string, limit: number): string {
  if (limit <= 0 || text.length === 0) {
    return '';
  }
  if (text.length <= limit) {
    return text;
  }

  const rough = text.slice(text.length - limit);
  const boundary = rough.search(/\s/u);
  if (boundary < 0) {
    return rough;
  }

  return rough.slice(boundary + 1).trim();
}

/**
 * Splits normalized knowledge text into deterministic, paragraph-aware chunks.
 * Empty or whitespace-only content yields no chunks; a short document yields
 * exactly one chunk.
 */
export function chunkKnowledgeText(
  raw: string,
  options: ChunkingOptions,
): readonly TextChunk[] {
  const normalized = normalizeKnowledgeContent(raw);
  if (normalized.length === 0) {
    return [];
  }
  if (normalized.length <= options.maxCharacters) {
    return [{ index: 0, content: normalized }];
  }

  const blocks = normalized
    .split(/\n{2,}/u)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);

  const chunks: string[] = [];
  let current = '';

  for (const block of blocks) {
    for (const piece of splitOversizedBlock(block, options.maxCharacters)) {
      if (current.length === 0) {
        current = piece;
        continue;
      }

      const candidate = `${current}\n\n${piece}`;
      if (candidate.length <= options.maxCharacters) {
        current = candidate;
        continue;
      }

      chunks.push(current);
      const overlap = overlapTail(current, options.overlapCharacters);
      const withOverlap = overlap.length > 0 ? `${overlap}\n\n${piece}` : piece;
      current =
        withOverlap.length <= options.maxCharacters ? withOverlap : piece;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks.map((content, index) => ({ index, content }));
}

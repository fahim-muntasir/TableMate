import { describe, expect, it } from 'vitest';
import { DEFAULT_CHUNKING_OPTIONS } from '../../../src/domain/ingestion.js';
import {
  chunkKnowledgeText,
  normalizeKnowledgeContent,
} from '../../../src/services/chunking.service.js';

const options = { ...DEFAULT_CHUNKING_OPTIONS };

function paragraph(label: string, length: number): string {
  return `${label} ${'word '.repeat(Math.ceil(length / 5)).slice(0, length)}`;
}

describe('normalizeKnowledgeContent', () => {
  it('canonicalizes line endings, tabs, and blank-line runs', () => {
    expect(
      normalizeKnowledgeContent('  Heading\r\n\r\n\tFirst   paragraph\r\n\r\n\r\nSecond\tparagraph  '),
    ).toBe('Heading\n\nFirst paragraph\n\nSecond paragraph');
  });

  it('converts non-breaking spaces and trims each line', () => {
    expect(normalizeKnowledgeContent(' a\u00a0b \n  c  \n')).toBe('a b\nc');
  });

  it('returns an empty string for whitespace-only content', () => {
    expect(normalizeKnowledgeContent(' \r\n\t \n\n ')).toBe('');
  });

  it('is idempotent', () => {
    const once = normalizeKnowledgeContent('A\r\n\r\n\r\nB   C');
    expect(normalizeKnowledgeContent(once)).toBe(once);
  });
});

describe('chunkKnowledgeText', () => {
  it('returns no chunks for empty or whitespace-only content', () => {
    expect(chunkKnowledgeText('  \r\n\t ', options)).toEqual([]);
  });

  it('keeps a short document as one chunk', () => {
    const result = chunkKnowledgeText('Reservations are accepted by phone.', options);

    expect(result).toHaveLength(1);
    expect(result[0]?.content).toBe('Reservations are accepted by phone.');
    expect(result[0]?.index).toBe(0);
  });

  it('is deterministic', () => {
    const text = Array.from({ length: 12 }, (_, index) =>
      paragraph(`Paragraph ${index}.`, 220),
    ).join('\n\n');

    expect(chunkKnowledgeText(text, options)).toEqual(
      chunkKnowledgeText(text, options),
    );
  });

  it('never exceeds the configured maximum and indexes chunks in order', () => {
    const text = Array.from({ length: 20 }, (_, index) =>
      paragraph(`Paragraph ${index}.`, 260),
    ).join('\n\n');

    const result = chunkKnowledgeText(text, {
      ...options,
      maxCharacters: 600,
      overlapCharacters: 100,
    });

    expect(result.length).toBeGreaterThan(1);
    expect(result.map((chunk) => chunk.index)).toEqual(
      result.map((_, index) => index),
    );
    for (const chunk of result) {
      expect(chunk.content.length).toBeLessThanOrEqual(600);
      expect(chunk.content.trim().length).toBeGreaterThan(0);
    }
  });

  it('carries overlap from the previous chunk into the next chunk', () => {
    const text = Array.from({ length: 12 }, (_, index) =>
      paragraph(`Paragraph ${index}.`, 160),
    ).join('\n\n');

    const result = chunkKnowledgeText(text, {
      ...options,
      maxCharacters: 420,
      overlapCharacters: 100,
    });

    expect(result.length).toBeGreaterThan(1);
    const previousTail = result[0]?.content.slice(-40);
    expect(previousTail).toBeDefined();
    expect(result[1]?.content).toContain(previousTail as string);
  });

  it('splits an oversized paragraph instead of emitting one huge chunk', () => {
    const sentence = 'This sentence has enough words to build a long paragraph. ';
    const text = sentence.repeat(60).trim();

    const result = chunkKnowledgeText(text, {
      ...options,
      maxCharacters: 400,
      overlapCharacters: 50,
    });

    expect(result.length).toBeGreaterThan(1);
    for (const chunk of result) {
      expect(chunk.content.length).toBeLessThanOrEqual(400);
    }
  });

  it('hard-splits a single word longer than the maximum', () => {
    const text = 'x'.repeat(950);

    const result = chunkKnowledgeText(text, {
      ...options,
      maxCharacters: 300,
      overlapCharacters: 0,
    });

    expect(result.length).toBeGreaterThan(1);
    for (const chunk of result) {
      expect(chunk.content.length).toBeLessThanOrEqual(300);
    }
    expect(result.map((chunk) => chunk.content).join('')).toBe(text);
  });

  it('keeps headings attached to the paragraph that follows them', () => {
    const text = [
      'Opening hours',
      paragraph('Weekday service.', 180),
      paragraph('Weekend service.', 180),
    ].join('\n\n');

    const result = chunkKnowledgeText(text, {
      ...options,
      maxCharacters: 500,
      overlapCharacters: 50,
    });

    expect(result[0]?.content.startsWith('Opening hours')).toBe(true);
  });

  it('handles a document just below and just above the maximum', () => {
    const below = 'a'.repeat(199);
    const above = `${'a'.repeat(200)} b`;

    const smallOptions = {
      ...options,
      maxCharacters: 200,
      overlapCharacters: 20,
    };

    expect(chunkKnowledgeText(below, smallOptions)).toHaveLength(1);
    expect(chunkKnowledgeText(above, smallOptions).length).toBeGreaterThan(1);
  });
});

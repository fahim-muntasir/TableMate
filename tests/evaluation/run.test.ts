import { afterEach, describe, expect, it, vi } from 'vitest';
import { main, parseCliOptions } from '../../evaluation/run.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('RAG evaluation CLI', () => {
  it('parses defaults and requires an explicit live opt-in', () => {
    const options = parseCliOptions(['--allow-live']);

    expect(options).toMatchObject({
      dryRun: false,
      allowLive: true,
      agent: false,
      judge: false,
      topK: 5,
      minSimilarity: 0.35,
      format: 'both',
    });
  });

  it('parses numeric and string options', () => {
    const options = parseCliOptions([
      '--allow-live',
      '--agent',
      '--judge',
      '--restaurant',
      'spice_garden',
      '--limit',
      '10',
      '--top-k',
      '3',
      '--min-similarity',
      '0.5',
      '--output',
      'out',
      '--format',
      'json',
    ]);

    expect(options).toMatchObject({
      allowLive: true,
      agent: true,
      judge: true,
      restaurant: 'spice_garden',
      limit: 10,
      topK: 3,
      minSimilarity: 0.5,
      output: 'out',
      format: 'json',
    });
  });

  it('rejects a live run without --allow-live', () => {
    expect(() => parseCliOptions([])).toThrow(/allow-live/i);
  });

  it('rejects combining --dry-run and --allow-live', () => {
    expect(() => parseCliOptions(['--dry-run', '--allow-live'])).toThrow(
      /cannot be combined/i,
    );
  });

  it('rejects --judge without --agent', () => {
    expect(() => parseCliOptions(['--allow-live', '--judge'])).toThrow(
      /requires --agent/i,
    );
  });

  it('rejects unknown options and missing values', () => {
    expect(() => parseCliOptions(['--unknown'])).toThrow(/Unknown option/);
    expect(() => parseCliOptions(['--allow-live', '--limit'])).toThrow(
      /requires a value/,
    );
  });

  it('rejects out-of-range numeric options', () => {
    expect(() => parseCliOptions(['--allow-live', '--top-k', '99'])).toThrow();
    expect(() =>
      parseCliOptions(['--allow-live', '--min-similarity', '2']),
    ).toThrow();
  });

  it('prints help without making provider calls', async () => {
    const write = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);

    await expect(main(['--help'])).resolves.toBe(0);
    expect(write).toHaveBeenCalled();
    expect(String(write.mock.calls[0]?.[0])).toContain('npm run eval:rag');
  });

  it('validates the dataset and seed grounding in a dry run', async () => {
    const write = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);

    await expect(main(['--dry-run'])).resolves.toBe(0);
    expect(
      write.mock.calls.some((call) =>
        String(call[0]).includes('Dataset validation passed'),
      ),
    ).toBe(true);
  });

  it('reports an unknown restaurant safely', async () => {
    const write = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);

    await expect(
      main(['--dry-run', '--restaurant', 'missing_restaurant']),
    ).resolves.toBe(1);
    expect(
      write.mock.calls.some((call) =>
        String(call[0]).includes('No questions exist for restaurant'),
      ),
    ).toBe(true);
  });
});

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { EvaluationDataset, JudgeScore } from '../../evaluation/domain.js';
import type { LoadedDataset } from '../../evaluation/dataset.js';
import { evaluateRetrieval } from '../../evaluation/retrieval-evaluator.js';
import { evaluateAgentAnswers } from '../../evaluation/agent-evaluator.js';
import { summarizeJudge } from '../../evaluation/judge.js';
import {
  buildEvaluationReport,
  renderMarkdown,
  writeEvaluationReport,
} from '../../evaluation/report.js';
import { makeChunk, makeQuestion } from './fixtures.js';

const tempDirectories: string[] = [];

afterEach(() => {
  for (const directory of tempDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function loadedDataset(): LoadedDataset {
  const dataset: EvaluationDataset = {
    schemaVersion: '1.0',
    version: '1.0.0',
    description: 'Test dataset',
    questions: [
      makeQuestion({ id: 'ok', question: 'OK?' }),
      makeQuestion({ id: 'failed', question: 'Fail?' }),
    ],
  };

  return { dataset, raw: '{}', sha256: 'a'.repeat(64) };
}

const JUDGE_SCORE: JudgeScore = {
  correctness: 5,
  faithfulness: 5,
  completeness: 4,
  relevance: 5,
  hallucination: false,
  uncertainty: 'not_applicable',
  rationale: 'Grounded in the retrieved policy.',
};

async function buildReport() {
  const loaded = loadedDataset();
  const retrieval = await evaluateRetrieval({
    questions: loaded.dataset.questions,
    search: async (_restaurantId, query) => {
      if (query === 'Fail?') {
        throw Object.assign(new Error('provider secret'), {
          code: 'RETRIEVAL_EMBEDDING_FAILED',
          retryable: true,
        });
      }
      return [makeChunk()];
    },
    topK: 5,
    minSimilarity: 0.35,
    now: () => 0,
  });
  const answer = await evaluateAgentAnswers({
    questions: loaded.dataset.questions,
    runQuestion: async (question) =>
      question.id === 'ok'
        ? {
            answer: 'The policy is documented.',
            retrievedChunks: [makeChunk()],
            retrievalCalled: true,
          }
        : {
            answer: 'I could not retrieve that information.',
            retrievedChunks: [],
            retrievalCalled: false,
            answerError: { code: 'MODEL_ERROR', retryable: true },
          },
    now: () => 0,
  });
  const judge = {
    results: [{ questionId: 'ok', score: JUDGE_SCORE }],
    summary: summarizeJudge([{ questionId: 'ok', score: JUDGE_SCORE }]),
  };

  return buildEvaluationReport({
    runId: 'eval_test',
    mode: 'agent',
    dryRun: false,
    startedAt: '2026-12-10T00:00:00.000Z',
    finishedAt: '2026-12-10T00:00:02.000Z',
    loaded,
    config: {
      topK: 5,
      minSimilarity: 0.35,
      embeddingModel: 'gemini-embedding-001',
      embeddingDimensions: 1536,
      chatModel: 'gemini-3.5-flash-lite',
      agent: true,
      judge: true,
    },
    retrieval,
    answer,
    judge,
  });
}

describe('evaluation report', () => {
  it('builds a comparable report with metrics, failures, samples, and advisory judge', async () => {
    const report = await buildReport();

    expect(report.schemaVersion).toBe('1.0');
    expect(report.durationMs).toBe(2_000);
    expect(report.dataset.questionCount).toBe(2);
    expect(report.retrieval.questionCount).toBe(2);
    expect(report.retrieval.errorCount).toBe(1);
    expect(report.answer?.questionCount).toBe(2);
    expect(report.judge?.questionCount).toBe(1);
    expect(report.failures).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ questionId: 'failed', phase: 'retrieval' }),
        expect.objectContaining({ questionId: 'failed', phase: 'answer' }),
      ]),
    );
    expect(report.samples.length).toBeGreaterThan(0);
    expect(report.samples[0]?.answer).toBeDefined();
    expect(report.samples[0]?.judge).toEqual(JUDGE_SCORE);
  });

  it('renders plain Markdown without leaking connection strings', async () => {
    const report = await buildReport();
    const markdown = renderMarkdown(report);

    expect(markdown).toContain('# TableMate RAG Evaluation Report');
    expect(markdown).toContain('## Retrieval metrics');
    expect(markdown).toContain('## Answer metrics');
    expect(markdown).toContain('## Advisory judge scores');
    expect(markdown).toContain('## Failed cases');
    expect(markdown).toContain('## Limitations');
    expect(markdown).toContain('provider');
    expect(markdown).not.toContain('provider secret');
    expect(markdown).not.toContain('DATABASE_URL');
    expect(markdown).not.toContain('GOOGLE_GENERATIVE_AI_API_KEY');
  });

  it('writes JSON and Markdown reports to the requested directory', async () => {
    const report = await buildReport();
    const directory = mkdtempSync(join(tmpdir(), 'tablemate-eval-report-'));
    tempDirectories.push(directory);
    const written = writeEvaluationReport(report, {
      outputDir: directory,
      baseName: 'run',
      format: 'both',
    });

    expect(written.jsonPath).toBeDefined();
    expect(written.markdownPath).toBeDefined();
    const json = JSON.parse(readFileSync(written.jsonPath ?? '', 'utf8')) as {
      runId: string;
      failures: unknown[];
    };
    expect(json.runId).toBe('eval_test');
    expect(json.failures.length).toBeGreaterThan(0);
    expect(readFileSync(written.markdownPath ?? '', 'utf8')).toContain(
      '# TableMate RAG Evaluation Report',
    );
  });

  it('supports JSON-only and Markdown-only output', async () => {
    const report = await buildReport();
    const jsonDirectory = mkdtempSync(join(tmpdir(), 'tablemate-eval-json-'));
    const markdownDirectory = mkdtempSync(
      join(tmpdir(), 'tablemate-eval-markdown-'),
    );
    tempDirectories.push(jsonDirectory, markdownDirectory);

    const jsonOnly = writeEvaluationReport(report, {
      outputDir: jsonDirectory,
      baseName: 'run',
      format: 'json',
    });
    const markdownOnly = writeEvaluationReport(report, {
      outputDir: markdownDirectory,
      baseName: 'run',
      format: 'markdown',
    });

    expect(jsonOnly.jsonPath).toBeDefined();
    expect(jsonOnly.markdownPath).toBeUndefined();
    expect(markdownOnly.jsonPath).toBeUndefined();
    expect(markdownOnly.markdownPath).toBeDefined();
  });
});

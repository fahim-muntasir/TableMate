import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  AnswerQuestionResult,
  AnswerSummary,
  EvaluationConfig,
  EvaluationFailure,
  EvaluationReport,
  EvaluationSample,
  JudgeQuestionResult,
  JudgeScore,
  JudgeSummary,
  RetrievalSummary,
} from './domain.js';
import type { LoadedDataset } from './dataset.js';
import { datasetCounts } from './dataset.js';
import type { AgentEvaluationResult } from './agent-evaluator.js';
import type { RetrievalEvaluationResult } from './retrieval-evaluator.js';
import type { JudgeQuestionsResult } from './judge.js';
import { safeSnippet } from './text.js';

export const REPORT_LIMITATIONS: readonly string[] = [
  'Deterministic fact matching is conservative and can miss correct paraphrases.',
  'The optional judge is advisory only and never overrides deterministic scores.',
  'The demo corpus is small, so metrics are directional rather than production-grade.',
  'Conflicting and outdated knowledge are covered by synthetic fixtures, not the demo seed.',
  'A live run requires a seeded and ingested database plus paid provider calls.',
  'Evaluation code is isolated from production agent behavior and prompts.',
];

export interface BuildEvaluationReportOptions {
  readonly runId: string;
  readonly mode: 'retrieval' | 'agent';
  readonly dryRun: boolean;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly loaded: LoadedDataset;
  readonly config: EvaluationConfig;
  readonly retrieval: RetrievalEvaluationResult;
  readonly answer?: AgentEvaluationResult | undefined;
  readonly judge?: JudgeQuestionsResult | undefined;
  readonly samplesLimit?: number | undefined;
}

function sampleResults(
  results: RetrievalEvaluationResult['results'],
  limit: number,
): RetrievalEvaluationResult['results'] {
  const selected: RetrievalEvaluationResult['results'][number][] = [];
  const scenarios = new Set<string>();

  for (const result of results) {
    if (selected.length >= limit) {
      break;
    }
    if (!scenarios.has(result.scenario)) {
      scenarios.add(result.scenario);
      selected.push(result);
    }
  }

  for (const result of results) {
    if (selected.length >= limit) {
      break;
    }
    if (!selected.includes(result)) {
      selected.push(result);
    }
  }

  return selected;
}

function judgeFailure(
  result: JudgeQuestionResult,
  questionsById: ReadonlyMap<string, { readonly scenario: EvaluationReport['failures'][number]['scenario']; readonly restaurantId: string }>,
): EvaluationFailure | null {
  if (result.error === undefined) {
    return null;
  }

  const question = questionsById.get(result.questionId);
  if (question === undefined) {
    return null;
  }

  return {
    questionId: result.questionId,
    restaurantId: question.restaurantId,
    scenario: question.scenario,
    phase: 'judge',
    error: result.error,
  };
}

export function buildEvaluationReport({
  runId,
  mode,
  dryRun,
  startedAt,
  finishedAt,
  loaded,
  config,
  retrieval,
  answer,
  judge,
  samplesLimit = 8,
}: BuildEvaluationReportOptions): EvaluationReport {
  const counts = datasetCounts(loaded.dataset);
  const questionsById = new Map(
    loaded.dataset.questions.map((question) => [question.id, question]),
  );
  const answerByQuestion = new Map<string, AnswerQuestionResult>(
    (answer?.results ?? []).map((result) => [result.questionId, result]),
  );
  const judgeByQuestion = new Map<string, JudgeScore>(
    (judge?.results ?? [])
      .filter(
        (
          result,
        ): result is JudgeQuestionResult & { readonly score: JudgeScore } =>
          result.score !== undefined,
      )
      .map((result) => [result.questionId, result.score]),
  );

  const failures: EvaluationFailure[] = [
    ...retrieval.failures,
    ...(answer?.failures ?? []),
    ...((judge?.results ?? [])
      .map((result) => judgeFailure(result, questionsById))
      .filter((failure): failure is EvaluationFailure => failure !== null)),
  ];

  const chunksByQuestionId =
    answer?.chunksByQuestionId ?? retrieval.chunksByQuestionId;

  const samples: EvaluationSample[] = sampleResults(
    retrieval.results,
    samplesLimit,
  ).map((result) => {
    const question = questionsById.get(result.questionId);
    const answerResult = answerByQuestion.get(result.questionId);
    const judgeScore = judgeByQuestion.get(result.questionId);
    const chunks = chunksByQuestionId.get(result.questionId) ?? [];

    return {
      questionId: result.questionId,
      question: question?.question ?? result.questionId,
      expectedDocumentKeys: result.expectedDocumentKeys,
      retrieved: chunks.map((chunk) => ({
        documentKey: chunk.documentKey,
        chunkIndex: chunk.chunkIndex,
        similarity: chunk.similarity,
        snippet: safeSnippet(chunk.content, 300),
      })),
      ...(answerResult !== undefined
        ? {
            answer: safeSnippet(answerResult.answer, 500),
            answerEvaluation: answerResult.evaluation,
          }
        : {}),
      ...(judgeScore !== undefined ? { judge: judgeScore } : {}),
    };
  });

  return {
    schemaVersion: '1.0',
    runId,
    mode,
    dryRun,
    startedAt,
    finishedAt,
    durationMs: Math.max(
      0,
      Date.parse(finishedAt) - Date.parse(startedAt),
    ),
    dataset: {
      version: loaded.dataset.version,
      sha256: loaded.sha256,
      questionCount: loaded.dataset.questions.length,
      restaurantCounts: counts.restaurants,
      scenarioCounts: counts.scenarios,
      topicCounts: counts.topics,
    },
    config,
    retrieval: retrieval.summary,
    answer: answer?.summary ?? null,
    judge: judge?.summary ?? null,
    failures,
    samples,
    limitations: REPORT_LIMITATIONS,
  };
}

function percentage(value: number): string {
  return `${(value * 100).toFixed(2)}%`;
}

function number(value: number): string {
  return value.toFixed(4);
}

function table(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  if (rows.length === 0) {
    return '_No data._';
  }

  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

function retrievalRows(summary: RetrievalSummary): readonly (readonly string[])[] {
  return [
    [
      'all',
      String(summary.questionCount),
      percentage(summary.precision),
      percentage(summary.recall),
      number(summary.mrr),
      percentage(summary.hitRate),
      String(summary.tenantViolationCount),
      String(summary.errorCount),
    ],
    [
      'answerable',
      String(summary.answerable.questionCount),
      percentage(summary.answerable.precision),
      percentage(summary.answerable.recall),
      number(summary.answerable.mrr),
      percentage(summary.answerable.hitRate),
      String(summary.answerable.tenantViolationCount),
      String(summary.answerable.errorCount),
    ],
  ];
}

function bucketRows(
  buckets: Readonly<Record<string, { questionCount: number; precision: number; recall: number; mrr: number; hitRate: number; errorCount: number }>>,
): readonly (readonly string[])[] {
  return Object.entries(buckets).map(([key, bucket]) => [
    key,
    String(bucket.questionCount),
    percentage(bucket.precision),
    percentage(bucket.recall),
    number(bucket.mrr),
    percentage(bucket.hitRate),
    String(bucket.errorCount),
  ]);
}

function answerTable(summary: AnswerSummary): string {
  return table(
    [
      'Scope',
      'Questions',
      'Errors',
      'Completeness',
      'Correctness',
      'Faithfulness',
      'Groundedness',
      'Relevance',
      'Hallucination',
      'Uncertainty',
    ],
    [
      [
        'all',
        String(summary.questionCount),
        String(summary.errorCount),
        percentage(summary.completeness),
        percentage(summary.correctness),
        percentage(summary.faithfulness),
        percentage(summary.groundedness),
        percentage(summary.relevanceRate),
        percentage(summary.hallucinationRate),
        percentage(summary.appropriateUncertaintyRate),
      ],
    ],
  );
}

export function renderMarkdown(report: EvaluationReport): string {
  const lines: string[] = [];
  lines.push('# TableMate RAG Evaluation Report');
  lines.push('');
  lines.push(`- Run ID: \`${report.runId}\``);
  lines.push(`- Mode: ${report.mode}`);
  lines.push(`- Dry run: ${report.dryRun ? 'yes' : 'no'}`);
  lines.push(`- Started: ${report.startedAt}`);
  lines.push(`- Finished: ${report.finishedAt}`);
  lines.push(`- Duration: ${report.durationMs} ms`);
  lines.push('');
  lines.push('## Dataset');
  lines.push('');
  lines.push(
    table(
      ['Field', 'Value'],
      [
        ['Version', report.dataset.version],
        ['SHA-256', `\`${report.dataset.sha256}\``],
        ['Questions', String(report.dataset.questionCount)],
        [
          'Restaurants',
          Object.entries(report.dataset.restaurantCounts)
            .map(([key, value]) => `${key}: ${value}`)
            .join(', '),
        ],
        [
          'Scenarios',
          Object.entries(report.dataset.scenarioCounts)
            .map(([key, value]) => `${key}: ${value}`)
            .join(', '),
        ],
      ],
    ),
  );
  lines.push('');
  lines.push('## Configuration');
  lines.push('');
  lines.push(
    table(
      ['Field', 'Value'],
      [
        ['Top K', String(report.config.topK)],
        ['Minimum similarity', String(report.config.minSimilarity)],
        ['Embedding model', report.config.embeddingModel ?? 'not used'],
        [
          'Embedding dimensions',
          report.config.embeddingDimensions === null
            ? 'not used'
            : String(report.config.embeddingDimensions),
        ],
        ['Chat model', report.config.chatModel ?? 'not used'],
        ['Agent evaluation', report.config.agent ? 'yes' : 'no'],
        ['Judge', report.config.judge ? 'yes (advisory)' : 'no'],
      ],
    ),
  );
  lines.push('');
  lines.push('## Retrieval metrics');
  lines.push('');
  lines.push(
    table(
      [
        'Scope',
        'Questions',
        'Precision',
        'Recall',
        'MRR',
        'Hit rate',
        'Tenant violations',
        'Errors',
      ],
      retrievalRows(report.retrieval),
    ),
  );
  lines.push('');
  lines.push(
    `Unanswerable/cross-restaurant: ${report.retrieval.unanswerable.questionCount} questions, empty-result rate ${percentage(report.retrieval.unanswerable.emptyRate)}, false-positive rate ${percentage(report.retrieval.unanswerable.falsePositiveRate)}.`,
  );
  lines.push('');
  lines.push('### By restaurant');
  lines.push('');
  lines.push(
    table(
      ['Restaurant', 'Questions', 'Precision', 'Recall', 'MRR', 'Hit rate', 'Errors'],
      bucketRows(report.retrieval.byRestaurant),
    ),
  );
  lines.push('');
  lines.push('### By scenario');
  lines.push('');
  lines.push(
    table(
      ['Scenario', 'Questions', 'Precision', 'Recall', 'MRR', 'Hit rate', 'Errors'],
      bucketRows(report.retrieval.byScenario),
    ),
  );
  lines.push('');
  lines.push('### By topic');
  lines.push('');
  lines.push(
    table(
      ['Topic', 'Questions', 'Precision', 'Recall', 'MRR', 'Hit rate', 'Errors'],
      bucketRows(report.retrieval.byTopic),
    ),
  );
  lines.push('');
  lines.push(
    `Retrieval latency: mean ${report.retrieval.latencyMs.mean.toFixed(1)} ms, p50 ${report.retrieval.latencyMs.p50.toFixed(1)} ms, p95 ${report.retrieval.latencyMs.p95.toFixed(1)} ms.`,
  );

  if (report.answer !== null) {
    lines.push('');
    lines.push('## Answer metrics');
    lines.push('');
    lines.push(answerTable(report.answer));
    lines.push('');
    lines.push(
      `Retrieval tool called rate: ${percentage(report.answer.retrievalCalledRate)}. Answer latency: mean ${report.answer.latencyMs.mean.toFixed(1)} ms, p50 ${report.answer.latencyMs.p50.toFixed(1)} ms, p95 ${report.answer.latencyMs.p95.toFixed(1)} ms.`,
    );
  }

  if (report.judge !== null) {
    lines.push('');
    lines.push('## Advisory judge scores');
    lines.push('');
    lines.push(
      table(
        ['Field', 'Value'],
        [
          ['Questions', String(report.judge.questionCount)],
          ['Errors', String(report.judge.errorCount)],
          ['Correctness', number(report.judge.correctness)],
          ['Faithfulness', number(report.judge.faithfulness)],
          ['Completeness', number(report.judge.completeness)],
          ['Relevance', number(report.judge.relevance)],
          ['Hallucination rate', percentage(report.judge.hallucinationRate)],
          ['Uncertainty rate', percentage(report.judge.uncertaintyRate)],
        ],
      ),
    );
    lines.push('');
    lines.push(
      'Judge scores are advisory and do not override deterministic results.',
    );
  }

  lines.push('');
  lines.push('## Failed cases');
  lines.push('');
  lines.push(
    table(
      ['Question', 'Restaurant', 'Scenario', 'Phase', 'Error', 'Retryable'],
      report.failures.map((failure) => [
        failure.questionId,
        failure.restaurantId,
        failure.scenario,
        failure.phase,
        failure.error.code,
        failure.error.retryable ? 'yes' : 'no',
      ]),
    ),
  );

  lines.push('');
  lines.push('## Samples');
  lines.push('');
  for (const sample of report.samples) {
    lines.push(`### ${sample.questionId}`);
    lines.push('');
    lines.push(`Question: ${sample.question}`);
    lines.push('');
    lines.push(`Expected documents: ${sample.expectedDocumentKeys.join(', ') || '(none)'}`);
    lines.push('');
    lines.push(
      table(
        ['Document', 'Chunk', 'Similarity', 'Snippet'],
        sample.retrieved.map((chunk) => [
          chunk.documentKey,
          String(chunk.chunkIndex),
          number(chunk.similarity),
          chunk.snippet.replace(/\|/g, '\\|'),
        ]),
      ),
    );
    if (sample.answer !== undefined) {
      lines.push('');
      lines.push(`Answer: ${sample.answer}`);
    }
    if (sample.answerEvaluation !== undefined) {
      lines.push('');
      lines.push(
        `Deterministic answer: completeness ${percentage(sample.answerEvaluation.completeness)}, correctness ${percentage(sample.answerEvaluation.correctness)}, faithfulness ${percentage(sample.answerEvaluation.faithfulness)}, groundedness ${percentage(sample.answerEvaluation.groundedness)}, hallucination ${sample.answerEvaluation.hallucination ? 'yes' : 'no'}.`,
      );
    }
    if (sample.judge !== undefined) {
      lines.push('');
      lines.push(
        `Judge (advisory): correctness ${sample.judge.correctness}/5, faithfulness ${sample.judge.faithfulness}/5, completeness ${sample.judge.completeness}/5, relevance ${sample.judge.relevance}/5, hallucination ${sample.judge.hallucination ? 'yes' : 'no'}, uncertainty ${sample.judge.uncertainty}.`,
      );
    }
    lines.push('');
  }

  lines.push('## Limitations');
  lines.push('');
  for (const limitation of report.limitations) {
    lines.push(`- ${limitation}`);
  }
  lines.push('');
  lines.push('## Run comparability');
  lines.push('');
  lines.push(
    'Compare runs only when the dataset SHA-256, top-K, similarity threshold, embedding model, and chat model match. The report records each value.',
  );
  lines.push('');

  return lines.join('\n');
}

export interface WriteEvaluationReportOptions {
  readonly outputDir: string;
  readonly baseName: string;
  readonly format: 'json' | 'markdown' | 'both';
}

export interface WrittenEvaluationReport {
  readonly jsonPath?: string;
  readonly markdownPath?: string;
}

export function writeEvaluationReport(
  report: EvaluationReport,
  { outputDir, baseName, format }: WriteEvaluationReportOptions,
): WrittenEvaluationReport {
  mkdirSync(outputDir, { recursive: true });
  const written: { jsonPath?: string; markdownPath?: string } = {};

  if (format === 'json' || format === 'both') {
    const jsonPath = join(outputDir, `${baseName}.json`);
    writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    written.jsonPath = jsonPath;
  }
  if (format === 'markdown' || format === 'both') {
    const markdownPath = join(outputDir, `${baseName}.md`);
    writeFileSync(markdownPath, renderMarkdown(report), 'utf8');
    written.markdownPath = markdownPath;
  }

  return written;
}

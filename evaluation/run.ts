import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { z } from 'zod';
import { createWaiterRunner } from '../src/agent/runner.js';
import {
  createCartTools,
  createKnowledgeTools,
  createMenuTools,
  createOrderTools,
} from '../src/agent/tools/index.js';
import { ConfigError, loadConfig } from '../src/config/env.js';
import { createKnowledgeRetrievalServices } from '../src/composition.js';
import { KNOWLEDGE_EMBEDDING_DIMENSIONS } from '../src/domain/ingestion.js';
import { createLogger } from '../src/logging/logger.js';
import { createCartService } from '../src/services/cart.service.js';
import { createMenuService } from '../src/services/menu.service.js';
import { createOrderApprovalService } from '../src/services/order-approval.service.js';
import { createOrderApprovalWorkflow } from '../src/services/order-approval-workflow.js';
import { createOrderService } from '../src/services/order.service.js';
import {
  createEvaluationSessionStore,
  createRecordingRetrievalService,
  recordedEvaluationChunks,
  toEvaluationChunk,
} from './adapters.js';
import {
  evaluateAgentAnswers,
  type AgentEvaluationResult,
} from './agent-evaluator.js';
import {
  loadEvaluationDataset,
  questionsForRestaurant,
  validateDatasetAgainstSeed,
} from './dataset.js';
import type { EvaluationConfig, EvaluationQuestion } from './domain.js';
import { judgeAnswers, type JudgeQuestionsResult } from './judge.js';
import { evaluateRetrieval, type EvaluationSearch } from './retrieval-evaluator.js';
import { buildEvaluationReport, writeEvaluationReport } from './report.js';
import { safeError } from './metrics.js';

const DEFAULT_OUTPUT_DIR = fileURLToPath(new URL('./reports', import.meta.url));

const cliOptionsSchema = z.strictObject({
  dryRun: z.boolean().default(false),
  allowLive: z.boolean().default(false),
  agent: z.boolean().default(false),
  judge: z.boolean().default(false),
  restaurant: z.string().trim().min(1).max(80).optional(),
  limit: z.coerce.number().int().min(1).max(1_000).optional(),
  topK: z.coerce.number().int().min(1).max(20).default(5),
  minSimilarity: z.coerce.number().finite().min(-1).max(1).default(0.35),
  output: z.string().trim().min(1).max(2_000).optional(),
  format: z.enum(['json', 'markdown', 'both']).default('both'),
  help: z.boolean().default(false),
});

type CliOptions = z.infer<typeof cliOptionsSchema>;

const USAGE = [
  'Usage: npm run eval:rag -- [options]',
  '',
  'Options:',
  '  --dry-run                 Validate the dataset and seed grounding without provider calls',
  '  --allow-live              Required for a live run; makes paid provider calls',
  '  --agent                   Also run the waiter agent and evaluate answers',
  '  --judge                   Run the advisory LLM judge (requires --agent)',
  '  --restaurant <id>         Evaluate only one dataset restaurant',
  '  --limit <n>               Evaluate at most n questions',
  '  --top-k <n>               Retrieval top-K (1-20, default 5)',
  '  --min-similarity <n>      Retrieval threshold (-1 to 1, default 0.35)',
  '  --output <dir>            Report directory',
  '  --format <json|markdown|both>',
  '  --help                    Show this help',
  '',
  'Examples:',
  '  npm run eval:rag -- --dry-run',
  '  npm run eval:rag -- --allow-live',
  '  npm run eval:rag -- --allow-live --agent --limit 10',
].join('\n');

function readValue(args: readonly string[], index: number, flag: string): string {
  const value = args[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error(`${flag} requires a value`);
  }
  return value;
}

export function parseCliOptions(args: readonly string[]): CliOptions {
  const raw: Record<string, unknown> = {};

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === undefined) {
      break;
    }

    switch (argument) {
      case '--dry-run':
        raw['dryRun'] = true;
        break;
      case '--allow-live':
        raw['allowLive'] = true;
        break;
      case '--agent':
        raw['agent'] = true;
        break;
      case '--judge':
        raw['judge'] = true;
        break;
      case '--help':
        raw['help'] = true;
        break;
      case '--restaurant':
        raw['restaurant'] = readValue(args, index, argument);
        index += 1;
        break;
      case '--limit':
        raw['limit'] = readValue(args, index, argument);
        index += 1;
        break;
      case '--top-k':
        raw['topK'] = readValue(args, index, argument);
        index += 1;
        break;
      case '--min-similarity':
        raw['minSimilarity'] = readValue(args, index, argument);
        index += 1;
        break;
      case '--output':
        raw['output'] = readValue(args, index, argument);
        index += 1;
        break;
      case '--format':
        raw['format'] = readValue(args, index, argument);
        index += 1;
        break;
      default:
        throw new Error(`Unknown option: ${argument}`);
    }
  }

  const parsed = cliOptionsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'option'} ${issue.message}`)
        .join('; '),
    );
  }

  if (parsed.data.help) {
    return parsed.data;
  }
  if (parsed.data.judge && !parsed.data.agent) {
    throw new Error('--judge requires --agent');
  }
  if (!parsed.data.dryRun && !parsed.data.allowLive) {
    throw new Error('Live evaluation requires --allow-live');
  }
  if (parsed.data.dryRun && parsed.data.allowLive) {
    throw new Error('--dry-run and --allow-live cannot be combined');
  }

  return parsed.data;
}

function selectQuestions(options: CliOptions): readonly EvaluationQuestion[] {
  const loaded = loadEvaluationDataset();
  const restaurantQuestions = questionsForRestaurant(
    loaded.dataset,
    options.restaurant,
  );

  if (restaurantQuestions.length === 0) {
    throw new Error(
      options.restaurant === undefined
        ? 'The evaluation dataset is empty'
        : `No questions exist for restaurant "${options.restaurant}"`,
    );
  }

  return options.limit === undefined
    ? restaurantQuestions
    : restaurantQuestions.slice(0, options.limit);
}

function printDatasetSummary(questions: readonly EvaluationQuestion[]): void {
  const restaurants = new Map<string, number>();
  const scenarios = new Map<string, number>();

  for (const question of questions) {
    restaurants.set(
      question.restaurantId,
      (restaurants.get(question.restaurantId) ?? 0) + 1,
    );
    scenarios.set(question.scenario, (scenarios.get(question.scenario) ?? 0) + 1);
  }

  process.stdout.write('RAG evaluation dataset\n');
  process.stdout.write(`Questions: ${questions.length}\n`);
  process.stdout.write(
    `Restaurants: ${[...restaurants.entries()]
      .map(([key, value]) => `${key} (${value})`)
      .join(', ')}\n`,
  );
  process.stdout.write(
    `Scenarios: ${[...scenarios.entries()]
      .map(([key, value]) => `${key} (${value})`)
      .join(', ')}\n`,
  );
}

function dryRun(questions: readonly EvaluationQuestion[]): number {
  const loaded = loadEvaluationDataset();
  const issues = validateDatasetAgainstSeed(loaded.dataset);
  printDatasetSummary(questions);

  if (issues.length > 0) {
    process.stderr.write('Dataset seed-grounding problems:\n');
    for (const issue of issues) {
      process.stderr.write(`- ${issue.questionId}: ${issue.message}\n`);
    }
    return 1;
  }

  process.stdout.write('Dataset validation passed. No provider calls were made.\n');
  return 0;
}

function reportConfig(input: {
  readonly options: CliOptions;
  readonly embeddingModel: string | null;
  readonly embeddingDimensions: number | null;
  readonly chatModel: string | null;
}): EvaluationConfig {
  return {
    topK: input.options.topK,
    minSimilarity: input.options.minSimilarity,
    embeddingModel: input.embeddingModel,
    embeddingDimensions: input.embeddingDimensions,
    chatModel: input.chatModel,
    agent: input.options.agent,
    judge: input.options.judge,
  };
}

async function liveRun(
  questions: readonly EvaluationQuestion[],
  options: CliOptions,
): Promise<number> {
  const config = loadConfig();
  const logger = createLogger({ level: config.logLevel });
  const startedAt = new Date().toISOString();
  const runId = `eval_${randomUUID()}`;
  const { database, retrievalService } = createKnowledgeRetrievalServices({
    config,
    logger,
  });

  try {
    await database.connect();
    const search: EvaluationSearch = async (restaurantId, query, searchOptions) => {
      const chunks = await retrievalService.search(
        restaurantId,
        query,
        searchOptions,
      );
      return chunks.map(toEvaluationChunk);
    };

    const retrieval = await evaluateRetrieval({
      questions,
      search,
      topK: options.topK,
      minSimilarity: options.minSimilarity,
      onProgress: (completed, total) => {
        if (completed === total || completed % 10 === 0) {
          process.stderr.write(`Retrieval progress: ${completed}/${total}\n`);
        }
      },
    });

    let answer: AgentEvaluationResult | undefined;
    let judge: JudgeQuestionsResult | undefined;

    if (options.agent) {
      const google = createGoogleGenerativeAI({ apiKey: config.googleApiKey });
      const model = google(config.geminiModel);
      const questionsById = new Map(
        questions.map((question) => [question.id, question]),
      );

      answer = await evaluateAgentAnswers({
        questions,
        runQuestion: async (question) => {
          const menuService = createMenuService();
          const cartService = createCartService(menuService);
          const approvalService = createOrderApprovalService();
          const orderService = createOrderService({
            cartService,
            menuService,
            approvalService,
          });
          const approvalWorkflow = createOrderApprovalWorkflow({
            orderService,
            approvalService,
          });
          const sessionStore = createEvaluationSessionStore();
          const recording = createRecordingRetrievalService(retrievalService);
          const tools = {
            ...createMenuTools({ menuService }),
            ...createCartTools({ cartService }),
            ...createOrderTools({ orderService }),
            ...createKnowledgeTools({
              retrievalService: recording,
              restaurantId: question.restaurantId,
            }),
          };
          const runner = createWaiterRunner({
            tools,
            model,
            sessionStore,
            approvalWorkflow,
          });
          const session = await sessionStore.createSession();
          const result = await runner.runTurn(question.question, session.sessionId);

          return {
            answer: result.text,
            retrievedChunks: recordedEvaluationChunks(recording.calls),
            retrievalCalled: recording.calls.length > 0,
            ...(result.ok
              ? {}
              : {
                  answerError: {
                    code: result.code,
                    retryable: result.code === 'MODEL_ERROR',
                  },
                }),
          };
        },
        onProgress: (completed, total) => {
          if (completed === total || completed % 5 === 0) {
            process.stderr.write(`Answer progress: ${completed}/${total}\n`);
          }
        },
      });

      if (options.judge) {
        judge = await judgeAnswers({
          model,
          results: answer.results,
          questionsById,
          chunksByQuestionId: answer.chunksByQuestionId,
        });
      }
    }

    const finishedAt = new Date().toISOString();
    const report = buildEvaluationReport({
      runId,
      mode: options.agent ? 'agent' : 'retrieval',
      dryRun: false,
      startedAt,
      finishedAt,
      loaded: loadEvaluationDataset(),
      config: reportConfig({
        options,
        embeddingModel: config.embeddingModel,
        embeddingDimensions: KNOWLEDGE_EMBEDDING_DIMENSIONS,
        chatModel: options.agent ? config.geminiModel : null,
      }),
      retrieval,
      ...(answer !== undefined ? { answer } : {}),
      ...(judge !== undefined ? { judge } : {}),
    });

    const outputDir =
      options.output === undefined
        ? DEFAULT_OUTPUT_DIR
        : resolve(process.cwd(), options.output);
    const baseName = `rag-eval-${startedAt.replace(/[^0-9A-Za-z]+/g, '-')}`;
    const written = writeEvaluationReport(report, {
      outputDir,
      baseName,
      format: options.format,
    });

    process.stdout.write('RAG evaluation complete.\n');
    process.stdout.write(
      `Retrieval: precision ${report.retrieval.precision}, recall ${report.retrieval.recall}, MRR ${report.retrieval.mrr}, hit rate ${report.retrieval.hitRate}, errors ${report.retrieval.errorCount}.\n`,
    );
    if (written.jsonPath !== undefined) {
      process.stdout.write(`JSON report: ${written.jsonPath}\n`);
    }
    if (written.markdownPath !== undefined) {
      process.stdout.write(`Markdown report: ${written.markdownPath}\n`);
    }
    return 0;
  } finally {
    await database.disconnect().catch(() => undefined);
  }
}

export async function main(args: readonly string[] = process.argv.slice(2)): Promise<number> {
  let options: CliOptions;
  try {
    options = parseCliOptions(args);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'Invalid options'}\n`);
    process.stderr.write(`${USAGE}\n`);
    return 1;
  }

  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }

  let questions: readonly EvaluationQuestion[];
  try {
    questions = selectQuestions(options);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'Dataset error'}\n`);
    return 1;
  }

  if (options.dryRun) {
    return dryRun(questions);
  }

  try {
    return await liveRun(questions, options);
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }

    process.stderr.write(
      `RAG evaluation failed safely: ${safeError(error).code}\n`,
    );
    return 1;
  }
}

const invokedPath = process.argv[1];
if (
  invokedPath !== undefined &&
  import.meta.url === pathToFileURL(invokedPath).href
) {
  void main().then((code) => {
    process.exitCode = code;
  });
}

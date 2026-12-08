import {
  ConfigError,
  loadConfig,
  type AppConfig,
} from './config/env.js';
import { createKnowledgeIngestionServices } from './composition.js';
import { DomainError } from './domain/errors.js';
import { IngestionError } from './domain/ingestion.js';
import type { KnowledgeService } from './services/knowledge.service.js';
import { createLogger } from './logging/logger.js';

const APP_NAME = 'tablemate-knowledge-ingest';
const PAGE_SIZE = 100;

interface IngestArguments {
  readonly restaurantId: string;
  readonly documentId?: string;
  readonly force: boolean;
}

function printUsage(): void {
  process.stderr.write(
    [
      'Usage: npm run knowledge:ingest -- <restaurantId> [documentId] [--force]',
      '',
      'Without a document ID, every published document for the restaurant is ingested.',
      'Use --force to re-embed even when the content and pipeline configuration are unchanged.',
      '',
    ].join('\n'),
  );
}

function parseArguments(argv: readonly string[]): IngestArguments | undefined {
  const positional: string[] = [];
  let force = false;

  for (const argument of argv) {
    if (argument === '--force') {
      force = true;
      continue;
    }
    if (argument.startsWith('-')) {
      return undefined;
    }
    positional.push(argument);
  }

  const restaurantId = positional[0];
  if (restaurantId === undefined || positional.length > 2) {
    return undefined;
  }

  const documentId = positional[1];
  return {
    restaurantId,
    ...(documentId === undefined ? {} : { documentId }),
    force,
  };
}

function resolveConfig(): AppConfig | undefined {
  try {
    return loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.stderr.write(
        'Copy .env.example to .env and fill in the required values.\n',
      );
      return undefined;
    }

    process.stderr.write(
      'Knowledge ingestion could not start because of a configuration error.\n',
    );
    return undefined;
  }
}

async function listPublishedDocumentIds(
  knowledgeService: KnowledgeService,
  restaurantId: string,
): Promise<readonly string[]> {
  const ids: string[] = [];
  let offset = 0;

  for (;;) {
    const page = await knowledgeService.listDocuments(restaurantId, {
      status: 'PUBLISHED',
      limit: PAGE_SIZE,
      offset,
    });
    ids.push(...page.documents.map((document) => document.id));

    offset += page.documents.length;
    if (offset >= page.total || page.documents.length === 0) {
      break;
    }
  }

  return ids;
}

function safeErrorCode(error: unknown): string {
  if (error instanceof IngestionError || error instanceof DomainError) {
    return error.code;
  }
  return 'INGESTION_FAILED';
}

async function main(): Promise<number> {
  const args = parseArguments(process.argv.slice(2));
  if (args === undefined) {
    printUsage();
    return 2;
  }

  const config = resolveConfig();
  if (config === undefined) {
    return 1;
  }

  const logger = createLogger({ level: config.logLevel });
  logger.info('knowledge.ingest.start', {
    app: APP_NAME,
    restaurantId: args.restaurantId,
    embeddingModel: config.embeddingModel,
    force: args.force,
  });

  const { database, knowledgeService, ingestionService } =
    createKnowledgeIngestionServices({ config, logger });

  try {
    await database.connect();
  } catch {
    process.stderr.write(
      'Knowledge ingestion could not connect to the database. Check DATABASE_URL and try again.\n',
    );
    await database.disconnect().catch(() => undefined);
    return 1;
  }

  let failures = 0;

  try {
    const documentIds =
      args.documentId === undefined
        ? await listPublishedDocumentIds(knowledgeService, args.restaurantId)
        : [args.documentId];

    if (documentIds.length === 0) {
      process.stdout.write('No published knowledge documents to ingest.\n');
      return 0;
    }

    for (const documentId of documentIds) {
      try {
        const result = await ingestionService.ingestDocument(
          args.restaurantId,
          documentId,
          { force: args.force },
        );
        process.stdout.write(
          `${result.outcome} ${documentId} version=${result.version} chunks=${result.chunkCount}\n`,
        );
      } catch (error) {
        failures += 1;
        const code = safeErrorCode(error);
        process.stderr.write(`FAILED ${documentId} code=${code}\n`);
        logger.warn('knowledge.ingest.document_failed', { documentId, code });
      }
    }
  } catch (error) {
    failures += 1;
    logger.error('knowledge.ingest.failed', { code: safeErrorCode(error) });
    process.stderr.write(
      'Knowledge ingestion stopped because of an unexpected error.\n',
    );
  } finally {
    try {
      await database.disconnect();
    } catch {
      logger.warn('knowledge.ingest.disconnect_failed');
    }
  }

  return failures === 0 ? 0 : 1;
}

void main()
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch(() => {
    process.stderr.write(
      'Knowledge ingestion could not start because of an unexpected error.\n',
    );
    process.exitCode = 1;
  });

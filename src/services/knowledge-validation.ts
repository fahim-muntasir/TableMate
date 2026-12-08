import type { z } from 'zod';
import { validationError } from '../domain/errors.js';

const MAX_ISSUE_LENGTH = 200;

function describeIssue(error: z.ZodError): string {
  const issue = error.issues[0];

  if (issue === undefined) {
    return 'the input is not valid';
  }

  const path = issue.path.join('.');
  const description = path === '' ? issue.message : `${path}: ${issue.message}`;

  return description.slice(0, MAX_ISSUE_LENGTH);
}

/** Parses service input and converts validation failures to safe domain errors. */
export function parseInput<T>(
  schema: z.ZodType<T>,
  value: unknown,
  label: string,
): T {
  const parsed = schema.safeParse(value);

  if (!parsed.success) {
    throw validationError(`${label}: ${describeIssue(parsed.error)}`);
  }

  return parsed.data;
}

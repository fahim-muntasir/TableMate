import { Prisma } from '../generated/prisma/client.js';

/**
 * Safe persistence error. It never carries Prisma messages, SQL, connection
 * strings, or credentials, so it can be logged or surfaced to a caller.
 */
export class DatabaseError extends Error {
  constructor() {
    super('The database operation could not be completed.');
    this.name = 'DatabaseError';
  }
}

/** A unique constraint was violated. `fields` identifies the reported target. */
export class UniqueConstraintError extends DatabaseError {
  readonly fields: readonly string[];

  constructor(fields: readonly string[] = []) {
    super();
    this.name = 'UniqueConstraintError';
    this.fields = fields;
  }
}

function uniqueFields(meta: unknown): readonly string[] {
  if (typeof meta !== 'object' || meta === null) {
    return [];
  }

  const target = (meta as { target?: unknown }).target;
  if (Array.isArray(target)) {
    return target.filter((value): value is string => typeof value === 'string');
  }
  if (typeof target === 'string') {
    return [target];
  }
  return [];
}

/**
 * Converts a Prisma failure into a safe persistence error. Non-Prisma errors
 * are returned as `undefined` so domain errors keep their identity.
 */
export function asDatabaseError(error: unknown): DatabaseError | undefined {
  if (error instanceof DatabaseError) {
    return error;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return new UniqueConstraintError(uniqueFields(error.meta));
    }
    return new DatabaseError();
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return new DatabaseError();
  }
  if (error instanceof Prisma.PrismaClientUnknownRequestError) {
    return new DatabaseError();
  }
  return undefined;
}

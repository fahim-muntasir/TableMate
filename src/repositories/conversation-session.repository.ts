import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import type { MessageRole, SessionStatus } from '../generated/prisma/enums.js';
import { asDatabaseError } from '../db/errors.js';

export interface StoredMessage {
  readonly role: MessageRole;
  readonly payload: unknown;
  readonly presentation: unknown;
}

export interface StoredSession {
  readonly sessionId: string;
  readonly customerId: string | null;
  readonly status: SessionStatus;
  readonly messages: readonly StoredMessage[];
}

export interface CreateSessionInput {
  readonly sessionId: string;
  readonly customerId?: string | null;
}

export interface ActiveSessionMetadata {
  readonly sessionId: string;
  readonly createdAt: Date;
  readonly lastActivityAt: Date;
}

export interface ConversationSessionRepository {
  createSession(input: CreateSessionInput): Promise<StoredSession>;
  findSession(sessionId: string): Promise<StoredSession | null>;
  findActiveSessionIdByCustomer(customerId: string): Promise<string | null>;
  findActiveSessionMetadataByCustomer(
    customerId: string,
  ): Promise<ActiveSessionMetadata | null>;
  appendMessages(sessionId: string, messages: readonly StoredMessage[]): Promise<boolean>;
  replaceMessages(sessionId: string, messages: readonly StoredMessage[]): Promise<boolean>;
  deleteSession(sessionId: string): Promise<boolean>;
}

function toJsonValue(value: unknown): Prisma.InputJsonValue {
  const serialized: unknown = JSON.parse(JSON.stringify(value));
  return serialized as Prisma.InputJsonValue;
}

function toNullableJsonValue(
  value: unknown,
): Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput {
  return value === null || value === undefined
    ? Prisma.DbNull
    : toJsonValue(value);
}

export function createConversationSessionRepository(
  prisma: PrismaClient,
): ConversationSessionRepository {
  return {
    async createSession({ sessionId, customerId = null }) {
      try {
        const row = await prisma.conversationSession.create({
          data: { id: sessionId, customerId },
          select: { id: true, customerId: true, status: true },
        });

        return {
          sessionId: row.id,
          customerId: row.customerId,
          status: row.status,
          messages: [],
        };
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async findSession(sessionId) {
      try {
        const row = await prisma.conversationSession.findUnique({
          where: { id: sessionId },
          include: { messages: { orderBy: { sequence: 'asc' } } },
        });

        if (row === null) {
          return null;
        }

        return {
          sessionId: row.id,
          customerId: row.customerId,
          status: row.status,
          messages: row.messages.map((message) => ({
            role: message.role,
            payload: message.payload,
            presentation: message.presentation,
          })),
        };
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async findActiveSessionIdByCustomer(customerId) {
      try {
        const row = await prisma.conversationSession.findFirst({
          where: { customerId, status: 'ACTIVE' },
          select: { id: true },
        });

        return row?.id ?? null;
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async findActiveSessionMetadataByCustomer(customerId) {
      try {
        const row = await prisma.conversationSession.findFirst({
          where: { customerId, status: 'ACTIVE' },
          select: { id: true, createdAt: true, lastActivityAt: true },
        });

        if (row === null) {
          return null;
        }

        return {
          sessionId: row.id,
          createdAt: row.createdAt,
          lastActivityAt: row.lastActivityAt,
        };
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async appendMessages(sessionId, messages) {
      if (messages.length === 0) {
        return true;
      }

      try {
        return await prisma.$transaction(async (tx) => {
          // Lock the session row so concurrent appends cannot reuse a sequence.
          const locked = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id"
            FROM "ConversationSession"
            WHERE "id" = ${sessionId} AND "status" = 'ACTIVE'
            FOR UPDATE
          `;

          if (locked.length === 0) {
            return false;
          }

          const aggregate = await tx.conversationMessage.aggregate({
            where: { sessionId },
            _max: { sequence: true },
          });
          const start = (aggregate._max.sequence ?? -1) + 1;

          await tx.conversationMessage.createMany({
            data: messages.map((message, index) => ({
              sessionId,
              sequence: start + index,
              role: message.role,
              payload: toJsonValue(message.payload),
              presentation: toNullableJsonValue(message.presentation),
            })),
          });
          await tx.conversationSession.update({
            where: { id: sessionId },
            data: { lastActivityAt: new Date() },
          });

          return true;
        });
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async replaceMessages(sessionId, messages) {
      try {
        return await prisma.$transaction(async (tx) => {
          const locked = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id"
            FROM "ConversationSession"
            WHERE "id" = ${sessionId} AND "status" = 'ACTIVE'
            FOR UPDATE
          `;

          if (locked.length === 0) {
            return false;
          }

          await tx.conversationMessage.deleteMany({ where: { sessionId } });
          if (messages.length > 0) {
            await tx.conversationMessage.createMany({
              data: messages.map((message, index) => ({
                sessionId,
                sequence: index,
                role: message.role,
                payload: toJsonValue(message.payload),
                presentation: toNullableJsonValue(message.presentation),
              })),
            });
          }
          await tx.conversationSession.update({
            where: { id: sessionId },
            data: { lastActivityAt: new Date() },
          });

          return true;
        });
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async deleteSession(sessionId) {
      try {
        const result = await prisma.conversationSession.deleteMany({
          where: { id: sessionId },
        });
        return result.count > 0;
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },
  };
}

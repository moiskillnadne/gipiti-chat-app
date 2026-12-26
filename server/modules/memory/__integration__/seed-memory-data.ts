/** Seeding and inspection helpers for the memory integration tests. */
import { randomUUID } from "node:crypto";

import { and, asc, eq, sql } from "drizzle-orm";

import { db } from "@/server/db/connection";
import {
  chat,
  chatMemoryState,
  memory,
  memoryFact,
  message,
} from "@/server/db/schema";
import type { ExtractMemoryResult } from "@/server/modules/memory/extract-memory";
import { ensureMemory } from "@/server/modules/memory/queries/memories";
import type { AcceptedOperation } from "@/server/modules/memory/validate-operations";
import {
  seedProject,
  seedUser,
} from "@/server/modules/projects/__integration__/seed-project-data";

const MINUTE_MS = 60_000;

export const minutesAgo = (minutes: number): Date =>
  new Date(Date.now() - minutes * MINUTE_MS);

export const seedMessageText = async (
  chatId: string,
  text: string,
  createdAt: Date,
  id: string = randomUUID()
): Promise<string> => {
  await db.insert(message).values({
    id,
    chatId,
    role: "user",
    parts: [{ type: "text", text }],
    attachments: [],
    createdAt,
    modelId: null,
  });
  return id;
};

export const seedChatOfProject = async (
  userId: string,
  projectId: string | null
): Promise<string> => {
  const [row] = await db
    .insert(chat)
    .values({
      userId,
      projectId,
      title: "Chat",
      createdAt: minutesAgo(600),
      modelId: "sonnet-5.6",
    })
    .returning({ id: chat.id });
  return row.id;
};

export type Scene = {
  userId: string;
  projectId: string;
  memoryId: string;
  chatId: string;
  messageId: string;
  messageAt: Date;
};

/** A user with a project whose one chat has a message and is due. */
export const seedScene = async (): Promise<Scene> => {
  const userId = await seedUser();
  const projectId = await seedProject({ userId });
  const chatId = await seedChatOfProject(userId, projectId);
  const messageAt = minutesAgo(60);
  const messageId = await seedMessageText(
    chatId,
    "The draft of the thesis is due on the twentieth of January",
    messageAt
  );
  const { id: memoryId } = await ensureMemory({ userId, projectId });
  await db
    .insert(chatMemoryState)
    .values({ chatId, memoryId, dueAt: minutesAgo(30) });

  return { userId, projectId, memoryId, chatId, messageId, messageAt };
};

const HOUR_MS = 60 * 60_000;
let nextFactCreatedAt = Date.now() - HOUR_MS;

/**
 * Facts are listed by `createdAt`, then by a random id: each gets a time of its
 * own, so that two seeded within a millisecond keep the order they were seeded.
 */
export const seedFact = async ({
  memoryId,
  text,
  origin = "chat",
  sourceChatId = null,
  sourceMessageId = null,
}: {
  memoryId: string;
  text: string;
  origin?: "chat" | "user";
  sourceChatId?: string | null;
  sourceMessageId?: string | null;
}): Promise<string> => {
  nextFactCreatedAt += 1;
  const [row] = await db
    .insert(memoryFact)
    .values({
      memoryId,
      text,
      kind: "fact",
      origin,
      sourceChatId,
      sourceMessageId,
      createdAt: new Date(nextFactCreatedAt),
      updatedAt: new Date(),
    })
    .returning({ id: memoryFact.id });
  return row.id;
};

export const readFacts = (memoryId: string) =>
  db
    .select()
    .from(memoryFact)
    .where(eq(memoryFact.memoryId, memoryId))
    .orderBy(asc(memoryFact.createdAt), asc(memoryFact.id));

export const readState = async (chatId: string, memoryId: string) => {
  const [row] = await db
    .select()
    .from(chatMemoryState)
    .where(
      and(
        eq(chatMemoryState.chatId, chatId),
        eq(chatMemoryState.memoryId, memoryId)
      )
    );
  return row;
};

export const readMemory = async (memoryId: string) => {
  const [row] = await db.select().from(memory).where(eq(memory.id, memoryId));
  return row;
};

export const countRows = async (memoryId: string) => {
  const [row] = await db.execute<{ facts: number; states: number }>(
    sql`SELECT
      (SELECT count(*)::int FROM "MemoryFact" WHERE "memory_id" = ${memoryId}) AS "facts",
      (SELECT count(*)::int FROM "ChatMemoryState" WHERE "memory_id" = ${memoryId}) AS "states"`
  );
  return row;
};

export const modelAnswer = (
  accepted: AcceptedOperation[]
): ExtractMemoryResult => ({
  accepted,
  rejected: [],
  usage: { inputTokens: 1, outputTokens: 1 },
  costUsd: 0,
});

export const addition = (
  sourceMessageId: string,
  text = "The thesis draft is due on 20 January"
): AcceptedOperation => ({
  op: "add",
  text,
  kind: "goal",
  sourceMessageId,
});

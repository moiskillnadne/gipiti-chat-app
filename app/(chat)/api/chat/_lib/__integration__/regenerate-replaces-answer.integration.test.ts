import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { ChatMessage } from "@/lib/types";
import { db } from "@/server/db/connection";
import { blobDeletion, message } from "@/server/db/schema";
import {
  deleteUsers,
  readVotedMessageIds,
  refuseDeletesOf,
  seedChat,
  seedMessage,
  seedUser,
  seedVote,
} from "@/server/modules/chat/__integration__/seed-chat-data";
import { getMessagesByChatId } from "@/server/modules/chat/queries/get-messages-by-chat-id";
import {
  PUBLIC_BLOB_HOST,
  TEST_BLOB_TOKEN,
} from "@/server/modules/uploads/__integration__/fake-blob-store";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import type { ChatTurnContext } from "../context";
import { enforceBalance } from "../enforce-balance";
import { persistAssistantTurn } from "../persist-assistant-turn";
import { findReplacedAnswerIds } from "../turn-history";
import type { TurnOutcome } from "../turn-lifecycle";

const OLD_FILE_URL = `${PUBLIC_BLOB_HOST}/generated/old-picture.png`;
const createdUserIds: string[] = [];

type Turn = {
  userId: string;
  chatId: string;
  questionId: string;
};

/** A chat with one question, its voted answer with a file. */
const seedAnsweredChat = async (): Promise<Turn & { answerId: string }> => {
  const userId = await seedUser();
  createdUserIds.push(userId);
  const chatId = await seedChat({ userId, createdAt: "2026-06-01 10:00:00" });
  const questionId = await seedMessage({
    chatId,
    createdAt: "2026-06-01 10:00:00",
  });
  const answerId = await seedMessage({
    chatId,
    createdAt: "2026-06-01 10:00:05",
    role: "assistant",
  });
  await db
    .update(message)
    .set({
      parts: [{ type: "file", mediaType: "image/png", url: OLD_FILE_URL }],
    })
    .where(eq(message.id, answerId));
  await seedVote({ chatId, messageId: answerId });

  return { userId, chatId, questionId, answerId };
};

/** The context of a regenerate that starts now, as `prepareChatTurn` reads it. */
const startRegenerate = async ({
  userId,
  chatId,
  questionId,
}: Turn): Promise<ChatTurnContext> => {
  const stored = await getMessagesByChatId({ id: chatId });
  const question = stored.find(({ id }) => id === questionId);

  return {
    userId,
    chatId,
    model: "test-model",
    stepLimit: 5,
    message: { id: questionId },
    userMessageCreatedAt: question?.createdAt,
    replacedAnswerIds: findReplacedAnswerIds(stored, questionId, true),
    lastUsage: {},
  } as unknown as ChatTurnContext;
};

const finish = async (
  ctx: ChatTurnContext,
  { text, outcome = "completed" }: { text: string; outcome?: TurnOutcome }
): Promise<string> => {
  const id = randomUUID();
  ctx.turnOutcome = outcome;
  await persistAssistantTurn(
    ctx,
    [
      {
        id,
        role: "assistant",
        parts: text ? [{ type: "text", text }] : [],
      } as ChatMessage,
    ],
    "text",
    { aborted: outcome === "aborted", finishedAt: new Date() }
  );
  return id;
};

const readAnswerIds = async (chatId: string): Promise<string[]> =>
  (await getMessagesByChatId({ id: chatId }))
    .filter(({ role }) => role === "assistant")
    .map(({ id }) => id);

const readQueuedUrls = async (userId: string): Promise<string[]> =>
  (
    await db
      .select({ url: blobDeletion.url })
      .from(blobDeletion)
      .where(eq(blobDeletion.userId, userId))
  ).map(({ url }) => url);

describe("a regenerate against a real database", () => {
  beforeEach(() => {
    createdUserIds.length = 0;
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", TEST_BLOB_TOKEN);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await deleteUsers(createdUserIds);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("replaces the old answer, its vote, and queues its file", async () => {
    const chat = await seedAnsweredChat();

    const newId = await finish(await startRegenerate(chat), { text: "new" });

    expect(await readAnswerIds(chat.chatId)).toEqual([newId]);
    expect(await readVotedMessageIds(chat.chatId)).toEqual([]);
    expect(await readQueuedUrls(chat.userId)).toEqual([OLD_FILE_URL]);
  });

  it("replaces the old answer with a stopped one that has text", async () => {
    const chat = await seedAnsweredChat();

    const newId = await finish(await startRegenerate(chat), {
      text: "half",
      outcome: "aborted",
    });

    expect(await readAnswerIds(chat.chatId)).toEqual([newId]);
  });

  it.each([
    ["a failed turn", { text: "half", outcome: "errored" as const }],
    ["a stop before any text", { text: "", outcome: "aborted" as const }],
  ])("keeps the old answer after %s", async (_name, result) => {
    const chat = await seedAnsweredChat();

    const newId = await finish(await startRegenerate(chat), result);

    expect(await readAnswerIds(chat.chatId)).toEqual([chat.answerId, newId]);
    expect(await readVotedMessageIds(chat.chatId)).toEqual([chat.answerId]);
    expect(await readQueuedUrls(chat.userId)).toEqual([]);
  });

  it("keeps the old answer when the balance refuses the turn", async () => {
    const chat = await seedAnsweredChat();
    const ctx = await startRegenerate(chat);

    const refusal = await enforceBalance({
      ...ctx,
      balanceCheck: { isSufficient: false },
    } as unknown as ChatTurnContext);

    expect(refusal?.status).toBe(429);
    const answerIds = await readAnswerIds(chat.chatId);
    expect(answerIds).toHaveLength(2);
    expect(answerIds).toContain(chat.answerId);
  });

  it("does not let a late earlier turn remove a newer answer", async () => {
    const chat = await seedAnsweredChat();
    const earlier = await startRegenerate(chat);
    const later = await startRegenerate(chat);

    const newerId = await finish(later, { text: "newer" });
    const lateId = await finish(earlier, { text: "late" });

    expect(await readAnswerIds(chat.chatId)).toEqual([newerId, lateId]);
  });

  it("removes nothing once a newer question is in the chat", async () => {
    const chat = await seedAnsweredChat();
    const ctx = await startRegenerate(chat);
    await seedMessage({
      chatId: chat.chatId,
      createdAt: "2026-06-01 10:01:00",
    });

    const newId = await finish(ctx, { text: "new" });

    expect(await readAnswerIds(chat.chatId)).toEqual([chat.answerId, newId]);
    expect(await readVotedMessageIds(chat.chatId)).toEqual([chat.answerId]);
    expect(await readQueuedUrls(chat.userId)).toEqual([]);
  });

  it("keeps both answers of the old bug", async () => {
    const chat = await seedAnsweredChat();
    const doubleId = await seedMessage({
      chatId: chat.chatId,
      createdAt: "2026-06-01 10:00:09",
      role: "assistant",
    });

    const newId = await finish(await startRegenerate(chat), { text: "new" });

    expect(await readAnswerIds(chat.chatId)).toEqual([
      chat.answerId,
      doubleId,
      newId,
    ]);
  });

  it("still saves the new answer when the old one cannot be removed", async () => {
    const chat = await seedAnsweredChat();
    const allowDeletes = await refuseDeletesOf({
      table: "Message_v2",
      column: "role",
      value: "assistant",
    });

    try {
      const newId = await finish(await startRegenerate(chat), { text: "new" });

      expect(await readAnswerIds(chat.chatId)).toEqual([chat.answerId, newId]);
      expect(await readVotedMessageIds(chat.chatId)).toEqual([chat.answerId]);
    } finally {
      await allowDeletes();
    }
  });

  it("leaves one answer after two regenerates in a row", async () => {
    const chat = await seedAnsweredChat();

    await finish(await startRegenerate(chat), { text: "second" });
    const thirdId = await finish(await startRegenerate(chat), {
      text: "third",
    });

    expect(await readAnswerIds(chat.chatId)).toEqual([thirdId]);
  });
});

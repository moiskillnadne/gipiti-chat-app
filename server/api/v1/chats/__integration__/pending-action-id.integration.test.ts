/**
 * `GET /chats/{chatId}/messages` over HTTP against the real database: the id of
 * a proposed change reaches the app only for the caller's own change that still
 * waits for an answer.
 */
import { eq } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { db } from "@/server/db/connection";
import { integrationAction, message, user } from "@/server/db/schema";
import { generateHashedPassword } from "@/server/db/utils";
import {
  deleteUsers,
  seedChat,
  seedMessage,
  seedUser,
} from "@/server/modules/chat/__integration__/seed-chat-data";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const ORIGIN = "http://localhost";
const PASSWORD = "Str0ng!Passw0rd";
const HOUR_MS = 3_600_000;
const handlers = createHandler(v1Router, { prefix: "/api/v1" });

type Owner = { userId: string; chatId: string; email: string };

const createdUserIds: string[] = [];

const seedOwner = async (): Promise<Owner> => {
  const userId = await seedUser();
  createdUserIds.push(userId);
  const [{ email }] = await db
    .update(user)
    .set({
      password: generateHashedPassword(PASSWORD),
      emailVerified: true,
    })
    .where(eq(user.id, userId))
    .returning({ email: user.email });
  const chatId = await seedChat({ userId, createdAt: "2026-01-01 10:00:00" });

  return { userId, chatId, email };
};

const signIn = async (email: string): Promise<string> => {
  const response = await handlers.POST(
    new Request(`${ORIGIN}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email,
        password: PASSWORD,
        client: { platform: "ios" },
      }),
    })
  );
  const { tokens } = (await response.json()) as {
    tokens: { accessToken: string };
  };

  return tokens.accessToken;
};

const proposeChange = async (
  owner: Owner,
  expiresAt = new Date(Date.now() + HOUR_MS)
): Promise<string> => {
  const [row] = await db
    .insert(integrationAction)
    .values({
      userId: owner.userId,
      chatId: owner.chatId,
      provider: "linear",
      toolName: "save_issue",
      toolArguments: {},
      status: "pending",
      expiresAt,
    })
    .returning({ id: integrationAction.id });

  return row.id;
};

describe("the id of a proposed change in the messages of API v1", () => {
  afterEach(async () => {
    await deleteUsers(createdUserIds.splice(0));
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("comes only with the caller's own change that still waits", async () => {
    // Arrange
    const owner = await seedOwner();
    const stranger = await seedOwner();
    const waiting = await proposeChange(owner);
    const expired = await proposeChange(owner, new Date(Date.now() - HOUR_MS));
    const foreign = await proposeChange(stranger);
    const parts = [waiting, expired, foreign].map((actionId) => ({
      type: "tool-callIntegrationTool",
      toolCallId: `call-${actionId}`,
      state: "output-available",
      input: { service: "linear", tool: "save_issue" },
      output: { status: "awaiting_confirmation", actionId },
    }));
    const messageId = await seedMessage({
      chatId: owner.chatId,
      createdAt: "2026-01-02 10:00:00",
      role: "assistant",
    });
    await db.update(message).set({ parts }).where(eq(message.id, messageId));
    const token = await signIn(owner.email);

    // Act
    const response = await handlers.GET(
      new Request(`${ORIGIN}/api/v1/chats/${owner.chatId}/messages`, {
        headers: { authorization: `Bearer ${token}` },
      })
    );
    const page = (await response.json()) as {
      items: { parts: { output?: unknown }[] }[];
    };

    // Assert
    expect(response.status).toBe(200);
    expect(page.items[0].parts.map((part) => part.output)).toEqual([
      { status: "pending", actionId: waiting },
      { status: "expired" },
      { status: "gone" },
    ]);
  });
});

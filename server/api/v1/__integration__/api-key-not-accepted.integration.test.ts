import { randomUUID } from "node:crypto";

import { afterAll, afterEach, describe, expect, it } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { db } from "@/server/db/connection";
import { user } from "@/server/db/schema";
import { createApiKey } from "@/server/modules/api-keys/create-api-key";
import { deleteUsers } from "@/server/modules/projects/__integration__/seed-project-data";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const PREFIX = "/api/v1";
const handlers = createHandler(v1Router, { prefix: PREFIX });
const createdUserIds: string[] = [];

const issueRealKey = async (): Promise<string> => {
  const [created] = await db
    .insert(user)
    .values({
      email: `key-refused-it-${randomUUID()}@example.test`,
      emailVerified: true,
    })
    .returning({ id: user.id });
  createdUserIds.push(created.id);

  const result = await createApiKey({
    expectedTokenVersion: 0,
    userId: created.id,
    name: "integration",
    spendLimitMinor: null,
    expiresAt: null,
  });
  if (result.kind !== "created") {
    throw new Error(`expected created, got ${result.kind}`);
  }

  return result.secret;
};

afterEach(async () => {
  await deleteUsers(createdUserIds.splice(0));
});

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("the internal API with an API key", () => {
  it.each(["/me", "/api-models", "/me/api-keys"])(
    "refuses a real, active key on GET %s with 401 invalid_token",
    async (path) => {
      // Arrange
      const secret = await issueRealKey();

      // Act
      const response = await handlers.GET(
        new Request(`http://localhost${PREFIX}${path}`, {
          headers: { authorization: `Bearer ${secret}` },
        })
      );

      // Assert
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({
        code: "UNAUTHORIZED",
        data: { reason: "invalid_token" },
      });
    }
  );
});

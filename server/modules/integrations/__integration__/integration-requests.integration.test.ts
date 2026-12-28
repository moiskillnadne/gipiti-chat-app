import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { integrationRequest, user } from "@/server/db/schema";
import { requestIntegration } from "@/server/modules/integrations/request-integration";
import {
  closeDatabaseConnection,
  resetMoneyTables,
} from "@/tests/integration/helpers";

const createUser = async (): Promise<string> => {
  const [account] = await db
    .insert(user)
    .values({ email: `requests-${randomUUID()}@example.com` })
    .returning({ id: user.id });

  return account.id;
};

const ask = async (userId: string, serviceName: string): Promise<void> => {
  await requestIntegration({
    userId,
    serviceName,
    isWithinLimit: async () => true,
  });
};

const readNames = async (): Promise<string[]> => {
  const rows = await db
    .select({ name: integrationRequest.serviceName })
    .from(integrationRequest)
    .orderBy(integrationRequest.createdAt);

  return rows.map(({ name }) => name);
};

beforeEach(async () => {
  await resetMoneyTables();
});

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("requests for a missing service", () => {
  it("stores a name once for a user", async () => {
    const userId = await createUser();

    await ask(userId, " amoCRM ");

    expect(await readNames()).toEqual(["amoCRM"]);
  });

  it("keeps one row for a repeat in another letter case", async () => {
    const userId = await createUser();
    await ask(userId, "МойСклад");

    await ask(userId, "мойсклад");

    expect(await readNames()).toEqual(["МойСклад"]);
  });

  it("keeps a row for each of two users", async () => {
    const first = await createUser();
    const second = await createUser();

    await ask(first, "amoCRM");
    await ask(second, "amocrm");

    expect(await readNames()).toEqual(["amoCRM", "amocrm"]);
  });

  it("deletes the requests with the account", async () => {
    const userId = await createUser();
    await ask(userId, "amoCRM");

    await db.delete(user).where(eq(user.id, userId));

    expect(await readNames()).toEqual([]);
  });
});

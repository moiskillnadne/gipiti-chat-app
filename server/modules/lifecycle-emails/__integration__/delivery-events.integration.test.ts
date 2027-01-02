import { createHmac, randomUUID } from "node:crypto";

import { desc, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { POST } from "@/app/api/webhooks/resend/route";
import { db } from "@/server/db/connection";
import { emailConsent, emailSend } from "@/server/db/schema";
import {
  closeDatabaseConnection,
  resetMoneyTables,
} from "@/tests/integration/helpers";
import { readState, seedAccount } from "./letters-fixtures";

const { SIGNING_KEY } = vi.hoisted(() => {
  const key = Buffer.from("integration-test-webhook-key");
  process.env.RESEND_WEBHOOK_SECRET = `whsec_${key.toString("base64")}`;

  return { SIGNING_KEY: key };
});

const deliver = (event: object): Promise<Response> => {
  const payload = JSON.stringify(event);
  const id = `msg_${randomUUID()}`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", SIGNING_KEY)
    .update(`${id}.${timestamp}.${payload}`)
    .digest("base64");

  return POST(
    new NextRequest("http://localhost/api/webhooks/resend", {
      method: "POST",
      body: payload,
      headers: {
        "svix-id": id,
        "svix-timestamp": timestamp,
        "svix-signature": `v1,${signature}`,
      },
    })
  );
};

const bounced = (type: string, data: object): object => ({
  type: "email.bounced",
  data: { ...data, bounce: { type } },
});

describe("delivery events of Resend against a real database", () => {
  beforeEach(async () => {
    vi.spyOn(console, "info").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
    await resetMoneyTables();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("stops by the id of the send and withdraws the consent, once", async () => {
    const userId = await seedAccount({ state: {}, isSubscribed: true });
    await db.insert(emailSend).values({
      userId,
      kind: "models",
      dedupeKey: `models:${userId}`,
      status: "sent",
      resendId: "resend-1",
    });
    const event = { type: "email.complained", data: { email_id: "resend-1" } };

    const first = await deliver(event);
    const repeat = await deliver(event);

    expect([first.status, repeat.status]).toEqual([200, 200]);
    await expect(readState(userId)).resolves.toMatchObject({
      stopReason: "complaint",
    });
    const consents = await db
      .select()
      .from(emailConsent)
      .where(eq(emailConsent.userId, userId))
      .orderBy(desc(emailConsent.id));
    expect(consents.map(({ isGranted }) => isGranted)).toEqual([false, true]);
  });

  it.each([
    [
      "a permanent bounce",
      (to: string) => bounced("Permanent", { to: [to] }),
      "bounce",
    ],
    [
      "a suppressed address",
      (to: string) => ({ type: "email.suppressed", data: { to: [to] } }),
      "bounce",
    ],
    [
      "a temporary bounce",
      (to: string) => bounced("Temporary", { to: [to] }),
      undefined,
    ],
    [
      "an unknown event",
      (to: string) => ({ type: "email.opened", data: { to: [to] } }),
      undefined,
    ],
  ])("treats %s, found by the address", async (_name, event, reason) => {
    const userId = await seedAccount({
      user: { email: "mixed.case@example.test" },
    });

    const response = await deliver(event("Mixed.Case@Example.test"));

    expect(response.status).toBe(200);
    expect((await readState(userId))?.stopReason).toBe(reason);
  });

  it("answers 200 for an address of nobody", async () => {
    const response = await deliver({
      type: "email.complained",
      data: { to: ["nobody@example.test"] },
    });

    expect(response.status).toBe(200);
  });

  it("refuses a wrong signature", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/webhooks/resend", {
        method: "POST",
        body: "{}",
        headers: {
          "svix-id": "msg_1",
          "svix-timestamp": String(Math.floor(Date.now() / 1000)),
          "svix-signature": "v1,d3Jvbmc=",
        },
      })
    );

    expect(response.status).toBe(400);
  });
});

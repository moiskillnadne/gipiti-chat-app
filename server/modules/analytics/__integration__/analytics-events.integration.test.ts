/**
 * The analytics store against a real Postgres: the insert, a resent batch, the
 * retention cleanup and the sign-up's anonymous id.
 */
import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/server/db/connection";
import { analyticsEvent, user } from "@/server/db/schema";
import { checkAnalyticsVolume } from "@/server/modules/analytics/check-analytics-volume";
import { cleanupAnalyticsEvents } from "@/server/modules/analytics/cleanup-analytics-events";
import { recordAnalyticsEvents } from "@/server/modules/analytics/record-analytics-events";
import { createUser } from "@/server/modules/users/queries/create-user";

const NOW = new Date("2026-12-29T12:00:00.000Z");

const signUp = (anonymousId?: string) =>
  createUser(
    `${randomUUID()}@example.test`,
    "Str0ng!Passw0rd",
    undefined,
    undefined,
    { ipKey: null, deviceId: null, ...(anonymousId && { anonymousId }) }
  );

const record = (
  events: unknown[],
  { anonymousId = randomUUID(), userId = null as string | null } = {}
) =>
  recordAnalyticsEvents(
    { sentAt: 0, events },
    { anonymousId, userId, country: "RU", receivedAt: NOW, app: null }
  );

const event = (id: string = randomUUID()) => ({
  id,
  name: "section_viewed",
  props: { page: "home", section: "hero" },
  context: {},
  path: "/",
  sessionId: randomUUID(),
  occurredAt: 0,
});

const insertAged = async (createdAt: Date, count: number): Promise<void> => {
  await db.insert(analyticsEvent).values(
    Array.from({ length: count }, () => ({
      id: randomUUID(),
      name: "page_viewed",
      props: {},
      context: {},
      createdAt,
    }))
  );
};

const countEvents = async (): Promise<number> =>
  (await db.select().from(analyticsEvent)).length;

beforeEach(async () => {
  vi.spyOn(console, "info").mockReturnValue(undefined);
  await db.execute(sql`TRUNCATE TABLE "AnalyticsEvent"`);
});

describe("the analytics store", () => {
  it("stores a batch and skips what is resent", async () => {
    const first = event();

    await record([first, first]);
    await record([first, event()]);

    expect(await countEvents()).toBe(2);
    const [row] = await db
      .select()
      .from(analyticsEvent)
      .where(eq(analyticsEvent.id, first.id));
    expect(row).toMatchObject({
      name: "section_viewed",
      path: "/",
      props: { page: "home", section: "hero" },
      context: expect.objectContaining({ country: "RU" }),
      createdAt: NOW,
    });
  });

  it("ties events to an account and deletes them with it", async () => {
    const account = await signUp();
    await record([event()], { userId: account.id });
    await record([event()]);

    await db.delete(user).where(eq(user.id, account.id));

    expect(await countEvents()).toBe(1);
  });

  it("stores the app's event with its platform and version", async () => {
    const installId = randomUUID();
    const app = { platform: "android" as const, version: "1.0.1" };

    await recordAnalyticsEvents(
      {
        sentAt: 0,
        events: [
          { ...event(), name: "app_opened", props: { isFirstOpen: true } },
        ],
      },
      {
        anonymousId: installId,
        userId: null,
        country: null,
        receivedAt: NOW,
        app,
      }
    );

    const [row] = await db.select().from(analyticsEvent);
    expect(row).toMatchObject({
      name: "app_opened",
      anonymousId: installId,
      context: expect.objectContaining({ app }),
    });
  });

  it("stores the sign-up's anonymous id, or null", async () => {
    const anonymousId = randomUUID();

    const fromWeb = await signUp(anonymousId);
    const fromApi = await signUp();

    expect(fromWeb.signupAnonymousId).toBe(anonymousId);
    expect(fromApi.signupAnonymousId).toBeNull();
  });

  it("deletes events older than 12 months, batch by batch", async () => {
    await insertAged(new Date("2025-12-29T11:59:00.000Z"), 5);
    await insertAged(new Date("2025-12-29T12:01:00.000Z"), 2);

    const deleted = await cleanupAnalyticsEvents(NOW, { batchSize: 2 });

    expect(deleted).toBe(5);
    expect(await countEvents()).toBe(2);
  });

  it("stops after one batch when the time budget is spent", async () => {
    await insertAged(new Date("2020-01-01T00:00:00.000Z"), 5);

    const deleted = await cleanupAnalyticsEvents(NOW, {
      batchSize: 2,
      timeBudgetMs: 0,
    });

    expect(deleted).toBe(2);
    expect(await countEvents()).toBe(3);
  });

  it("counts the events of the last 24 hours", async () => {
    await insertAged(new Date("2026-12-29T11:00:00.000Z"), 3);
    await insertAged(new Date("2026-12-28T11:00:00.000Z"), 2);

    const total = await checkAnalyticsVolume(NOW);

    expect(total).toBe(3);
  });
});

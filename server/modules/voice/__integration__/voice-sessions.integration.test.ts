import { randomUUID } from "node:crypto";

import { eq, inArray } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { GET as runCleanupCron } from "@/app/api/cron/cleanup-payment-intents/route";
import { db } from "@/server/db/connection";
import { user, voiceSession } from "@/server/db/schema";
import { finishVoiceSession } from "@/server/modules/voice/finish-voice-session";
import { insertVoiceSession } from "@/server/modules/voice/queries/insert-voice-session";
import { startVoiceSession } from "@/server/modules/voice/start-voice-session";
import { transcribeVoiceSession } from "@/server/modules/voice/transcribe-voice-session";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const MS_PER_DAY = 86_400_000;
const CRON_SECRET = "integration-cron-secret";

const createdUserIds: string[] = [];

const seedUser = async (isEmailVerified: boolean): Promise<string> => {
  const [row] = await db
    .insert(user)
    .values({
      email: `voice-it-${randomUUID()}@example.test`,
      emailVerified: isEmailVerified,
    })
    .returning({ id: user.id });
  createdUserIds.push(row.id);

  return row.id;
};

const seedVerifiedUser = (): Promise<string> => seedUser(true);

/** The gateway answers the token request with a token and a socket URL. */
const stubGatewayMint = (): void => {
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          token: "vcst_integration",
          url: "wss://gateway.example.test/stt",
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
  );
};

const stubGatewayFailure = (): void => {
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(JSON.stringify({ error: { message: "down" } }), {
        status: 500,
        headers: { "content-type": "application/json" },
      })
  );
};

const startFor = (userId: string) =>
  startVoiceSession({
    userId,
    isVoiceInputEnabled: true,
    isBehindProxy: false,
  });

const rowsOf = (userId: string) =>
  db.select().from(voiceSession).where(eq(voiceSession.userId, userId));

const startedSessionId = async (userId: string): Promise<string> => {
  const started = await startFor(userId);
  if (started.status !== "started") {
    throw new Error(`expected a started session, got ${started.status}`);
  }

  return started.sessionId;
};

describe("voice sessions against a real database", () => {
  beforeEach(() => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "integration-gateway-key");
    vi.stubEnv("CRON_SECRET", CRON_SECRET);
    vi.spyOn(console, "error").mockReturnValue(undefined);
    vi.spyOn(console, "log").mockReturnValue(undefined);
    stubGatewayMint();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await db.delete(user).where(inArray(user.id, createdUserIds));
    }
    await closeDatabaseConnection();
  });

  it("reserves 180 seconds and stores the row for a fresh account", async () => {
    // Arrange
    const userId = await seedVerifiedUser();

    // Act
    const result = await startFor(userId);

    // Assert
    expect(result).toMatchObject({
      status: "started",
      maxDurationSeconds: 180,
      remainingSecondsToday: 3420,
      token: "vcst_integration",
    });
    const [row] = await rowsOf(userId);
    expect(row).toMatchObject({
      reservedSeconds: 180,
      usedSeconds: null,
      finishedAt: null,
    });
  });

  it("counts finished sessions by use, unfinished by reservation, and ignores other days", async () => {
    // Arrange
    const userId = await seedVerifiedUser();
    await insertVoiceSession({ userId, model: "m", reservedSeconds: 180 });
    const finished = await insertVoiceSession({
      userId,
      model: "m",
      reservedSeconds: 180,
    });
    await finishVoiceSession({
      userId,
      sessionId: finished.id,
      durationMs: 20_000,
    });
    await insertVoiceSession({
      userId,
      model: "m",
      reservedSeconds: 3000,
      createdAt: new Date(Date.now() - 2 * MS_PER_DAY),
    });

    // Act
    const result = await startFor(userId);

    // Assert: 180 unfinished + 20 finished + this 180; the old day counts 0.
    expect(result).toMatchObject({
      status: "started",
      maxDurationSeconds: 180,
      remainingSecondsToday: 3600 - 180 - 20 - 180,
    });
  });

  it("reserves min(180, remaining) when less than 180 seconds are left", async () => {
    // Arrange
    const userId = await seedVerifiedUser();
    await insertVoiceSession({ userId, model: "m", reservedSeconds: 3500 });

    // Act
    const result = await startFor(userId);

    // Assert
    expect(result).toMatchObject({
      status: "started",
      maxDurationSeconds: 100,
      remainingSecondsToday: 0,
    });
  });

  it("refuses when fewer than 10 seconds are left, and starts at exactly 10", async () => {
    // Arrange
    const refusedUserId = await seedVerifiedUser();
    await insertVoiceSession({
      userId: refusedUserId,
      model: "m",
      reservedSeconds: 3591,
    });
    const allowedUserId = await seedVerifiedUser();
    await insertVoiceSession({
      userId: allowedUserId,
      model: "m",
      reservedSeconds: 3590,
    });

    // Act
    const refused = await startFor(refusedUserId);
    const allowed = await startFor(allowedUserId);

    // Assert
    expect(refused).toMatchObject({
      status: "daily_limit_reached",
      limitSeconds: 3600,
    });
    expect(allowed).toMatchObject({
      status: "started",
      maxDurationSeconds: 10,
    });
  });

  it("refuses the 41st session of the day however short the earlier ones were", async () => {
    // Arrange
    const userId = await seedVerifiedUser();
    for (let position = 0; position < 40; position += 1) {
      const created = await insertVoiceSession({
        userId,
        model: "m",
        reservedSeconds: 10,
      });
      await finishVoiceSession({
        userId,
        sessionId: created.id,
        durationMs: 0,
      });
    }

    // Act
    const result = await startFor(userId);

    // Assert
    expect(result).toMatchObject({ status: "daily_limit_reached" });
    expect(await rowsOf(userId)).toHaveLength(40);
  });

  it("never reserves more than the day holds when starts race", async () => {
    // Arrange: 200 seconds are left, so one start of 180 fits, then 20 more.
    const userId = await seedVerifiedUser();
    await insertVoiceSession({ userId, model: "m", reservedSeconds: 3400 });

    // Act
    const results = await Promise.all(
      Array.from({ length: 6 }, () => startFor(userId))
    );

    // Assert
    const started = results.filter(({ status }) => status === "started");
    expect(started).toHaveLength(2);
    const reservedTotal = (await rowsOf(userId)).reduce(
      (sum, row) => sum + row.reservedSeconds,
      0
    );
    expect(reservedTotal).toBe(3600);
  });

  it("lowers used seconds to the reported duration and never raises them", async () => {
    // Arrange
    const userId = await seedVerifiedUser();
    const sessionId = await startedSessionId(userId);

    // Act
    const first = await finishVoiceSession({
      userId,
      sessionId,
      durationMs: 12_345,
    });
    const second = await finishVoiceSession({
      userId,
      sessionId,
      durationMs: 150_000,
    });

    // Assert
    expect(first).toEqual({ status: "finished", remainingSecondsToday: 3587 });
    expect(second).toEqual(first);
    const [row] = await rowsOf(userId);
    expect(row.usedSeconds).toBe(13);
    expect(row.finishedAt).not.toBeNull();
  });

  it("caps used seconds at the reservation for a longer reported duration", async () => {
    // Arrange
    const userId = await seedVerifiedUser();
    const sessionId = await startedSessionId(userId);

    // Act
    await finishVoiceSession({ userId, sessionId, durationMs: 600_000 });

    // Assert
    const [row] = await rowsOf(userId);
    expect(row.usedSeconds).toBe(180);
  });

  it("gives the whole allowance back for a session whose socket never opened", async () => {
    // Arrange
    const userId = await seedVerifiedUser();
    const sessionId = await startedSessionId(userId);

    // Act
    const result = await finishVoiceSession({
      userId,
      sessionId,
      durationMs: 0,
    });

    // Assert
    expect(result).toEqual({ status: "finished", remainingSecondsToday: 3600 });
  });

  it("answers not_found for a missing session and for another account's, and leaves it unfinished", async () => {
    // Arrange
    const ownerId = await seedVerifiedUser();
    const strangerId = await seedVerifiedUser();
    const sessionId = await startedSessionId(ownerId);

    // Act
    const foreign = await finishVoiceSession({
      userId: strangerId,
      sessionId,
      durationMs: 1000,
    });
    const missing = await finishVoiceSession({
      userId: ownerId,
      sessionId: randomUUID(),
      durationMs: 1000,
    });

    // Assert
    expect(foreign).toEqual({ status: "not_found" });
    expect(missing).toEqual({ status: "not_found" });
    const [row] = await rowsOf(ownerId);
    expect(row.finishedAt).toBeNull();
  });

  it("deletes the reservation when the gateway cannot mint a token", async () => {
    // Arrange
    const userId = await seedVerifiedUser();
    stubGatewayFailure();

    // Act
    const result = await startFor(userId);

    // Assert
    expect(result).toEqual({ status: "upstream_failed" });
    expect(await rowsOf(userId)).toHaveLength(0);
  });

  it("refuses an unverified email and a disabled flag without writing", async () => {
    // Arrange
    const unverifiedId = await seedUser(false);
    const verifiedId = await seedVerifiedUser();

    // Act
    const unverifiedResult = await startFor(unverifiedId);
    const disabledResult = await startVoiceSession({
      userId: verifiedId,
      isVoiceInputEnabled: false,
      isBehindProxy: false,
    });

    // Assert
    expect(unverifiedResult).toEqual({ status: "email_not_verified" });
    expect(disabledResult).toEqual({ status: "voice_unavailable" });
    expect(await rowsOf(unverifiedId)).toHaveLength(0);
    expect(await rowsOf(verifiedId)).toHaveLength(0);
  });

  it("is cleaned up by the hourly cron after 30 days and not before", async () => {
    // Arrange
    const userId = await seedVerifiedUser();
    const recent = await insertVoiceSession({
      userId,
      model: "m",
      reservedSeconds: 10,
      createdAt: new Date(Date.now() - 29 * MS_PER_DAY),
    });
    await insertVoiceSession({
      userId,
      model: "m",
      reservedSeconds: 10,
      createdAt: new Date(Date.now() - 31 * MS_PER_DAY),
    });

    // Act
    const response = await runCleanupCron(
      new Request("https://example.test/api/cron/cleanup-payment-intents", {
        headers: { authorization: `Bearer ${CRON_SECRET}` },
      })
    );

    // Assert
    expect(response.status).toBe(200);
    expect((await rowsOf(userId)).map(({ id }) => id)).toEqual([recent.id]);
  });

  const stubTranscription = (): void => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify({ text: "привет" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
    );
  };

  const twoSeconds = (): Uint8Array => new Uint8Array(24_000 * 2).fill(0xff);

  it("counts a recording transcribed after a finish with zero", async () => {
    // Arrange
    const userId = await seedVerifiedUser();
    const sessionId = await startedSessionId(userId);
    await finishVoiceSession({ userId, sessionId, durationMs: 0 });
    stubTranscription();

    // Act
    const result = await transcribeVoiceSession({
      userId,
      sessionId,
      audio: twoSeconds(),
    });

    // Assert
    expect(result).toMatchObject({ status: "transcribed", text: "привет" });
    const [row] = await rowsOf(userId);
    expect(row.usedSeconds).toBe(2);
  });

  it("keeps a transcribed recording counted through a later finish", async () => {
    // Arrange
    const userId = await seedVerifiedUser();
    const sessionId = await startedSessionId(userId);
    stubTranscription();
    const audio = twoSeconds();

    // Act
    await transcribeVoiceSession({ userId, sessionId, audio });
    await transcribeVoiceSession({ userId, sessionId, audio });
    await finishVoiceSession({ userId, sessionId, durationMs: 0 });

    // Assert
    const [row] = await rowsOf(userId);
    expect(row.usedSeconds).toBe(2);
    expect(row.finishedAt).not.toBeNull();
  });
});

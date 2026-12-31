import { beforeEach, describe, expect, it, vi } from "vitest";

type ReturnedIntentRow = { id: string };

type IntentUpdate = Record<string, unknown>;

const { dbState } = vi.hoisted(() => ({
  dbState: {
    expiredRows: [] as ReturnedIntentRow[],
    deletedRows: [] as ReturnedIntentRow[],
    updates: [] as IntentUpdate[],
    updateCalls: 0,
    deleteCalls: 0,
    deleteError: null as Error | null,
  },
}));

// The session housekeeping has its own queries and its own integration test.
const { deleteDeadAuthRecordsMock } = vi.hoisted(() => ({
  deleteDeadAuthRecordsMock: vi.fn(),
}));
vi.mock("@/server/modules/auth/queries/auth-sessions", () => ({
  deleteDeadAuthRecords: deleteDeadAuthRecordsMock,
}));

// Deleting expired sign-in attempts has its own integration test.
const { deleteSignInAttemptsMock } = vi.hoisted(() => ({
  deleteSignInAttemptsMock: vi.fn(),
}));
vi.mock(
  "@/server/modules/auth/external/queries/delete-expired-sign-in-attempts",
  () => ({ deleteExpiredSignInAttempts: deleteSignInAttemptsMock })
);

// Deleting stale uploads has its own unit and integration tests.
const { cleanupStaleUploadsMock } = vi.hoisted(() => ({
  cleanupStaleUploadsMock: vi.fn(),
}));
vi.mock("@/server/modules/uploads/cleanup-stale-uploads", () => ({
  cleanupStaleUploads: cleanupStaleUploadsMock,
}));

// The deletion queue has its own integration test.
const { deleteQueuedBlobsMock, envState } = vi.hoisted(() => ({
  deleteQueuedBlobsMock: vi.fn(),
  envState: { isProductionDeployment: true },
}));
vi.mock("@/server/modules/uploads/delete-queued-blobs", () => ({
  deleteQueuedBlobs: deleteQueuedBlobsMock,
}));
vi.mock("@/server/env", () => ({
  get isProductionDeployment() {
    return envState.isProductionDeployment;
  },
}));

// Deleting old voice sessions has its own integration test.
const { deleteVoiceSessionsMock } = vi.hoisted(() => ({
  deleteVoiceSessionsMock: vi.fn(),
}));
vi.mock("@/server/modules/voice/queries/delete-old-voice-sessions", () => ({
  deleteVoiceSessionsCreatedBefore: deleteVoiceSessionsMock,
}));

// Deleting old analytics events has its own integration test.
const { cleanupAnalyticsEventsMock } = vi.hoisted(() => ({
  cleanupAnalyticsEventsMock: vi.fn(),
}));
vi.mock("@/server/modules/analytics/cleanup-analytics-events", () => ({
  cleanupAnalyticsEvents: cleanupAnalyticsEventsMock,
}));

const { checkAnalyticsVolumeMock } = vi.hoisted(() => ({
  checkAnalyticsVolumeMock: vi.fn(),
}));
vi.mock("@/server/modules/analytics/check-analytics-volume", () => ({
  checkAnalyticsVolume: checkAnalyticsVolumeMock,
}));

// The sweep of deleted accounts has its own integration test.
const { sweepDeletedAccountsMock } = vi.hoisted(() => ({
  sweepDeletedAccountsMock: vi.fn(),
}));
vi.mock("@/server/modules/account-deletion/sweep-deleted-accounts", () => ({
  sweepDeletedAccounts: sweepDeletedAccountsMock,
}));

// Minimal Drizzle stand-in: `update().set().where().returning()` resolves to
// the rows the UPDATE would return, `delete().where().returning()` to the rows
// the DELETE would return. Which rows match is covered by the integration test.
vi.mock("@/server/db/connection", () => ({
  db: {
    update: () => {
      dbState.updateCalls += 1;
      return {
        set: (values: IntentUpdate) => {
          dbState.updates.push(values);
          return {
            where: () => ({
              returning: () => Promise.resolve(dbState.expiredRows),
            }),
          };
        },
      };
    },
    delete: () => {
      dbState.deleteCalls += 1;
      return {
        where: () => ({
          returning: () =>
            dbState.deleteError
              ? Promise.reject(dbState.deleteError)
              : Promise.resolve(dbState.deletedRows),
        }),
      };
    },
  },
}));

import { GET } from "../route";

const NO_DELETIONS = {
  deletedCount: 0,
  keptCount: 0,
  failedCount: 0,
  givenUpCount: 0,
  isStoreDown: false,
};
const CRON_SECRET = "test-cron-secret";
const CRON_URL = "https://example.test/api/cron/cleanup-payment-intents";

const buildRows = (count: number): ReturnedIntentRow[] =>
  Array.from({ length: count }, (_unused, position) => ({
    id: `intent_${position}`,
  }));

const callCron = async (authorization?: string): Promise<Response> =>
  GET(
    new Request(CRON_URL, {
      headers: authorization ? { authorization } : {},
    })
  );

describe("GET /api/cron/cleanup-payment-intents", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", CRON_SECRET);
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
    dbState.expiredRows = [];
    dbState.deletedRows = [];
    dbState.updates = [];
    dbState.updateCalls = 0;
    dbState.deleteCalls = 0;
    dbState.deleteError = null;
    deleteDeadAuthRecordsMock
      .mockReset()
      .mockResolvedValue({ sessions: 4, refreshTokens: 5 });
    deleteSignInAttemptsMock.mockReset().mockResolvedValue(10);
    sweepDeletedAccountsMock
      .mockReset()
      .mockResolvedValue({ sweptCount: 0, failedCount: 0, deferredCount: 0 });
    cleanupStaleUploadsMock
      .mockReset()
      .mockResolvedValue({ deleted: 6, skipped: 1 });
    deleteVoiceSessionsMock.mockReset().mockResolvedValue(7);
    cleanupAnalyticsEventsMock.mockReset().mockResolvedValue(8);
    checkAnalyticsVolumeMock.mockReset().mockResolvedValue(9);
    envState.isProductionDeployment = true;
    deleteQueuedBlobsMock.mockReset().mockResolvedValue(NO_DELETIONS);
  });

  it.each([
    ["an ordinary retry", { failedCount: 1 }, undefined],
    ["rows given up", { failedCount: 3, givenUpCount: 2 }, 2],
    [
      "a store that refuses everything",
      { failedCount: 3, isStoreDown: true },
      3,
    ],
  ])("counts %s of the queued files", async (_case, change, expected) => {
    // Arrange
    deleteQueuedBlobsMock.mockResolvedValue({ ...NO_DELETIONS, ...change });

    // Act
    const response = await callCron(`Bearer ${CRON_SECRET}`);

    // Assert
    expect((await response.json()).failedCount).toBe(expected);
  });

  it("counts a queue step that threw as one failure", async () => {
    // Arrange
    deleteQueuedBlobsMock.mockRejectedValue(new Error("database down"));

    // Act
    const response = await callCron(`Bearer ${CRON_SECRET}`);

    // Assert
    expect(await response.json()).toMatchObject({ failedCount: 1 });
  });

  it("leaves the queued files alone outside production", async () => {
    // Arrange
    envState.isProductionDeployment = false;

    // Act
    const response = await callCron(`Bearer ${CRON_SECRET}`);

    // Assert
    expect(deleteQueuedBlobsMock).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({
      deletedFiles: null,
      failedFileDeletions: null,
    });
  });

  it("returns 401 without the cron secret and touches nothing", async () => {
    // Act
    const response = await callCron();

    // Assert
    expect(response.status).toBe(401);
    expect(dbState.updateCalls).toBe(0);
    expect(dbState.deleteCalls).toBe(0);
  });

  it("returns 401 for a wrong secret", async () => {
    // Act
    const response = await callCron("Bearer wrong-secret");

    // Assert
    expect(response.status).toBe(401);
    expect(dbState.updateCalls).toBe(0);
    expect(dbState.deleteCalls).toBe(0);
  });

  it("rejects `Bearer undefined` when CRON_SECRET is not configured", async () => {
    // Arrange
    vi.stubEnv("CRON_SECRET", undefined);

    // Act
    const response = await callCron("Bearer undefined");

    // Assert
    expect(response.status).toBe(401);
    expect(dbState.updateCalls).toBe(0);
    expect(dbState.deleteCalls).toBe(0);
  });

  it("reports how many intents were expired and deleted", async () => {
    // Arrange
    dbState.expiredRows = buildRows(3);
    dbState.deletedRows = buildRows(2);

    // Act
    const response = await callCron(`Bearer ${CRON_SECRET}`);
    const body = await response.json();

    // Assert
    expect(response.status).toBe(200);
    expect(body).toEqual({
      expired: 3,
      deleted: 2,
      deletedAuthSessions: 4,
      deletedRefreshTokens: 5,
      deletedUploads: 6,
      skippedUploads: 1,
      deletedVoiceSessions: 7,
      deletedAnalyticsEvents: 8,
      analyticsEventsLastDay: 9,
      deletedSignInAttempts: 10,
      sweptAccounts: 0,
      deletedFiles: 0,
      failedFileDeletions: 0,
      timestamp: expect.any(String),
      message:
        "Marked 3 payment intents as expired. Deleted 2 old payment intents.",
    });
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });

  it("still reports the intent cleanup when the session cleanup fails", async () => {
    // Arrange
    dbState.expiredRows = buildRows(3);
    dbState.deletedRows = buildRows(2);
    deleteDeadAuthRecordsMock.mockRejectedValue(new Error("db down"));

    // Act
    const response = await callCron(`Bearer ${CRON_SECRET}`);
    const body = await response.json();

    // Assert
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      expired: 3,
      deleted: 2,
      deletedAuthSessions: null,
      deletedRefreshTokens: null,
    });
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("API session cleanup failed"),
      expect.any(Error)
    );
  });

  it("still reports the intent cleanup when the upload cleanup fails", async () => {
    // Arrange
    dbState.expiredRows = buildRows(1);
    cleanupStaleUploadsMock.mockRejectedValue(new Error("store down"));

    // Act
    const response = await callCron(`Bearer ${CRON_SECRET}`);
    const body = await response.json();

    // Assert
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      expired: 1,
      deletedUploads: null,
      skippedUploads: null,
    });
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("Upload cleanup failed"),
      expect.any(Error)
    );
  });

  it("counts a failed analytics cleanup and still reports the rest", async () => {
    // Arrange
    cleanupAnalyticsEventsMock.mockRejectedValue(new Error("db down"));

    // Act
    const response = await callCron(`Bearer ${CRON_SECRET}`);

    // Assert
    expect(await response.json()).toMatchObject({
      deletedAnalyticsEvents: null,
      deletedVoiceSessions: 7,
      failedCount: 1,
    });
  });

  it("counts a failed sign-in attempt cleanup and still reports the rest", async () => {
    // Arrange
    deleteSignInAttemptsMock.mockRejectedValue(new Error("db down"));

    // Act
    const response = await callCron(`Bearer ${CRON_SECRET}`);

    // Assert
    expect(await response.json()).toMatchObject({
      deletedSignInAttempts: null,
      analyticsEventsLastDay: 9,
      failedCount: 1,
    });
  });

  it("uses one UPDATE and one DELETE however many intents match", async () => {
    // Arrange
    dbState.expiredRows = buildRows(50);
    dbState.deletedRows = buildRows(40);

    // Act
    await callCron(`Bearer ${CRON_SECRET}`);

    // Assert
    expect(dbState.updateCalls).toBe(1);
    expect(dbState.deleteCalls).toBe(1);
    expect(dbState.updates).toEqual([
      { status: "expired", updatedAt: expect.any(Date) },
    ]);
  });

  it("logs the 30-day retention period", async () => {
    // Arrange
    const logSpy = vi.spyOn(console, "log").mockReturnValue(undefined);

    // Act
    await callCron(`Bearer ${CRON_SECRET}`);

    // Assert
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining("older than 30 days")
    );
  });

  it("returns 500 and logs the error when the database fails", async () => {
    // Arrange
    const databaseError = new Error("db unavailable");
    dbState.deleteError = databaseError;
    const errorSpy = vi.spyOn(console, "error").mockReturnValue(undefined);

    // Act
    const response = await callCron(`Bearer ${CRON_SECRET}`);
    const body = await response.json();

    // Assert
    expect(response.status).toBe(500);
    expect(body).toEqual({ error: "Payment intent cleanup failed" });
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("Payment intent cleanup failed"),
      databaseError
    );
  });
});

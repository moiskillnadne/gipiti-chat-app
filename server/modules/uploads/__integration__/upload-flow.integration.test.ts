import { eq, sql } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { GET as runCleanupCron } from "@/app/api/cron/cleanup-payment-intents/route";
import { db } from "@/server/db/connection";
import { projectFile, upload } from "@/server/db/schema";
import type { ClientUploadRequest } from "@/server/integrations/blob/client-upload";
import { STORE_HEAD_TIMEOUT_MS } from "@/server/integrations/blob/store";
import {
  deleteUsers,
  seedProject,
  seedUser,
} from "@/server/modules/projects/__integration__/seed-project-data";
import { attachUploadToProject } from "@/server/modules/projects/attach-upload-to-project";
import { deleteProjectFileForUser } from "@/server/modules/projects/delete-project-file-for-user";
import { cleanupStaleUploads } from "@/server/modules/uploads/cleanup-stale-uploads";
import { completeUpload } from "@/server/modules/uploads/complete-upload";
import { deleteQueuedBlobs } from "@/server/modules/uploads/delete-queued-blobs";
import { initiateUpload } from "@/server/modules/uploads/initiate-upload";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import {
  type FakeBlobStore,
  PUBLIC_BLOB_HOST,
  startFakeBlobStore,
  TEST_BLOB_TOKEN,
} from "./fake-blob-store";

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const CRON_SECRET = "integration-cron-secret";
const MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const CSV_BYTES = Buffer.from("a,b\n1,2\n", "utf8");
// "Привет" in Windows-1251, as Russian-locale Excel writes it.
const CP1251_BYTES = Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
const PREVET_UTF8 = Buffer.from("Привет", "utf8");

let store: FakeBlobStore;
const originalFetch = globalThis.fetch;
const createdUserIds: string[] = [];

const newUser = async (): Promise<string> => {
  const userId = await seedUser();
  createdUserIds.push(userId);

  return userId;
};

beforeAll(async () => {
  store = await startFakeBlobStore();
});

beforeEach(() => {
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", TEST_BLOB_TOKEN);
  vi.stubEnv("VERCEL_BLOB_API_URL", store.apiUrl);
  vi.stubEnv("VERCEL_BLOB_RETRIES", "0");
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.spyOn(console, "log").mockReturnValue(undefined);
  vi.spyOn(console, "warn").mockReturnValue(undefined);
  // The one outbound HTTP the services make with the global `fetch` is the
  // read of a public blob URL; everything else (the test's own PUT to the
  // fake store) goes through.
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const publicRead = store.respondToPublicRead(String(input));

    return publicRead
      ? Promise.resolve(publicRead)
      : originalFetch(input, init);
  });
  store.clear();
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await deleteUsers(createdUserIds);
  createdUserIds.length = 0;
});

afterAll(async () => {
  await store.close();
  await closeDatabaseConnection();
});

type StartedUpload = {
  uploadId: string;
  request: ClientUploadRequest;
  mediaType: string;
};

const startUpload = async ({
  userId,
  purpose = "chat_attachment",
  filename = "data.csv",
  sizeBytes = 100,
  mediaType,
}: {
  userId: string;
  purpose?: "chat_attachment" | "project_file";
  filename?: string;
  sizeBytes?: number;
  mediaType?: string;
}): Promise<StartedUpload> => {
  const result = await initiateUpload({
    userId,
    purpose,
    filename,
    sizeBytes,
    mediaType,
    isBehindUploadFront: false,
  });
  if (result.status !== "started") {
    throw new Error(`Expected a started upload, got ${result.status}`);
  }

  return result;
};

const sendAsClient = (
  request: ClientUploadRequest,
  bytes: Buffer
): Promise<Response> =>
  originalFetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: new Uint8Array(bytes),
  });

const readUpload = async (uploadId: string) => {
  const [row] = await db.select().from(upload).where(eq(upload.id, uploadId));

  return row;
};

const ageUploadByMinutes = async (
  uploadId: string,
  minutes: number
): Promise<void> => {
  await db
    .update(upload)
    .set({ createdAt: new Date(Date.now() - minutes * 60 * 1000) })
    .where(eq(upload.id, uploadId));
};

const ageUpload = async (uploadId: string, days: number): Promise<void> => {
  await db
    .update(upload)
    .set({ createdAt: new Date(Date.now() - days * MILLISECONDS_PER_DAY) })
    .where(eq(upload.id, uploadId));
};

describe("starting, sending and completing an upload", () => {
  it("takes a Windows-1251 text file through the signed request and stores it as UTF-8", async () => {
    // Arrange
    const userId = await newUser();
    const started = await startUpload({ userId });

    // Act
    const sent = await sendAsClient(started.request, CP1251_BYTES);
    const completed = await completeUpload({
      userId,
      uploadId: started.uploadId,
    });

    // Assert
    expect(sent.status).toBe(200);
    expect(completed).toMatchObject({
      status: "ready",
      upload: {
        id: started.uploadId,
        name: "data.csv",
        mediaType: "text/csv",
        sizeBytes: PREVET_UTF8.byteLength,
        isTruncated: false,
      },
    });
    const originalPathname = `u/${userId}/${started.uploadId}/data.csv`;
    const normalisedPathname = `u/${userId}/${started.uploadId}/normalized/data.csv`;
    // The original stays: while it exists the store refuses a second PUT to
    // its pathname, which the client's token would still allow.
    expect(store.pathnames().sort()).toEqual(
      [originalPathname, normalisedPathname].sort()
    );
    expect(store.read(originalPathname)).toEqual(CP1251_BYTES);
    expect(store.read(normalisedPathname)).toEqual(PREVET_UTF8);
    expect(store.deletedUrls).toEqual([]);
    expect((await readUpload(started.uploadId)).url).toBe(
      `${PUBLIC_BLOB_HOST}/${normalisedPathname}`
    );
  });

  it("refuses at the store a request that does not match what was signed", async () => {
    // Arrange
    const userId = await newUser();
    const started = await startUpload({
      userId,
      purpose: "project_file",
      filename: "a.pdf",
      mediaType: "application/pdf",
    });

    // Act
    const sent = await originalFetch(started.request.url, {
      method: "PUT",
      headers: { ...started.request.headers, "x-content-type": "text/plain" },
      body: new Uint8Array(Buffer.from("x")),
    });

    // Assert
    expect(sent.status).toBe(403);
    expect(store.pathnames()).toEqual([]);
  });

  it("answers the same on a second complete and writes nothing more to the store", async () => {
    // Arrange
    const userId = await newUser();
    const started = await startUpload({ userId });
    await sendAsClient(started.request, CP1251_BYTES);
    const first = await completeUpload({ userId, uploadId: started.uploadId });
    const writesAfterFirst = [...store.writes];
    const deletionsAfterFirst = [...store.deletedUrls];

    // Act
    const second = await completeUpload({ userId, uploadId: started.uploadId });

    // Assert
    expect(second).toEqual(first);
    expect(store.writes).toEqual(writesAfterFirst);
    expect(store.deletedUrls).toEqual(deletionsAfterFirst);
  });

  it("ends two simultaneous completes with one ready row, one stored copy and one answer", async () => {
    // Arrange
    const userId = await newUser();
    const started = await startUpload({ userId });
    await sendAsClient(started.request, CP1251_BYTES);

    // Act
    const [first, second] = await Promise.all([
      completeUpload({ userId, uploadId: started.uploadId }),
      completeUpload({ userId, uploadId: started.uploadId }),
    ]);

    // Assert
    expect(first.status).toBe("ready");
    expect(second).toEqual(first);
    const normalisedPathname = `u/${userId}/${started.uploadId}/normalized/data.csv`;
    // The client's own write, then the UTF-8 copy, once.
    expect(store.writes).toEqual([
      `u/${userId}/${started.uploadId}/data.csv`,
      normalisedPathname,
    ]);
    expect(store.pathnames().sort()).toEqual(
      [`u/${userId}/${started.uploadId}/data.csv`, normalisedPathname].sort()
    );
    const rows = await db
      .select()
      .from(upload)
      .where(eq(upload.userId, userId));
    expect(rows.map(({ status }) => status)).toEqual(["ready"]);
  });

  it("answers store_unavailable at the time limit and stays retryable when the store stalls", async () => {
    // Arrange: the SDK's own retries are on, as in production.
    vi.stubEnv("VERCEL_BLOB_RETRIES", undefined);
    const userId = await newUser();
    const started = await startUpload({ userId });
    await sendAsClient(started.request, CSV_BYTES);
    store.setDelayMs(STORE_HEAD_TIMEOUT_MS + 2000);
    const startedAt = Date.now();

    // Act
    const stalled = await completeUpload({
      userId,
      uploadId: started.uploadId,
    });
    const stalledMs = Date.now() - startedAt;
    const rowAfterStall = await readUpload(started.uploadId);
    store.setDelayMs(0);
    const retried = await completeUpload({
      userId,
      uploadId: started.uploadId,
    });

    // Assert
    expect(stalled).toEqual({ status: "store_unavailable" });
    expect(stalledMs).toBeLessThan(STORE_HEAD_TIMEOUT_MS + 1500);
    expect(rowAfterStall.status).toBe("pending");
    expect(retried.status).toBe("ready");
  }, 20_000);

  it("holds no database transaction open at any moment of a call that heads, downloads and writes", async () => {
    // Arrange: a Windows-1251 file, so head, download and put all happen.
    const userId = await newUser();
    const started = await startUpload({ userId });
    await sendAsClient(started.request, CP1251_BYTES);
    store.setDelayMs(150);
    const samples: { idleInTransaction: number; requestsInFlight: number }[] =
      [];
    let isSettled = false;

    // Act
    const completing = completeUpload({
      userId,
      uploadId: started.uploadId,
    }).finally(() => {
      isSettled = true;
    });
    while (!isSettled) {
      const rows = await db.execute(
        sql`SELECT count(*)::int AS total FROM pg_stat_activity
            WHERE datname = current_database()
              AND pid <> pg_backend_pid()
              AND state LIKE 'idle in transaction%'`
      );
      samples.push({
        idleInTransaction: Number(rows[0].total),
        requestsInFlight: store.inFlightRequests(),
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const result = await completing;

    // Assert
    expect(result.status).toBe("ready");
    expect(samples.length).toBeGreaterThan(3);
    expect(Math.max(...samples.map((sample) => sample.idleInTransaction))).toBe(
      0
    );
    expect(samples.some((sample) => sample.requestsInFlight > 0)).toBe(true);
  });

  it("refuses a second PUT to the original after complete, because the original is kept", async () => {
    // Arrange
    const userId = await newUser();
    const started = await startUpload({ userId });
    await sendAsClient(started.request, CP1251_BYTES);
    await completeUpload({ userId, uploadId: started.uploadId });

    // Act
    const second = await sendAsClient(started.request, Buffer.from("other"));

    // Assert
    expect(second.status).toBe(400);
  });

  it("is not found once the completion window has passed, and finishes inside it", async () => {
    // Arrange
    const userId = await newUser();
    const late = await startUpload({ userId, filename: "late.csv" });
    const inTime = await startUpload({ userId, filename: "in-time.csv" });
    await sendAsClient(late.request, Buffer.from("a"));
    await sendAsClient(inTime.request, Buffer.from("a"));
    await ageUploadByMinutes(late.uploadId, 50);
    await ageUploadByMinutes(inTime.uploadId, 40);

    // Act
    const lateResult = await completeUpload({
      userId,
      uploadId: late.uploadId,
    });
    const inTimeResult = await completeUpload({
      userId,
      uploadId: inTime.uploadId,
    });

    // Assert
    expect(lateResult).toEqual({ status: "not_found" });
    expect(inTimeResult.status).toBe("ready");
  });

  it("refuses an empty file at the start and rejects a stored blob with no bytes", async () => {
    // Arrange
    const userId = await newUser();
    const started = await startUpload({
      userId,
      filename: "scan.pdf",
      mediaType: "application/pdf",
    });
    store.seed(
      `u/${userId}/${started.uploadId}/scan.pdf`,
      Buffer.alloc(0),
      "application/pdf"
    );

    // Act
    const emptyStart = await initiateUpload({
      userId,
      purpose: "chat_attachment",
      filename: "empty.pdf",
      sizeBytes: 0,
      isBehindUploadFront: false,
    });
    const result = await completeUpload({ userId, uploadId: started.uploadId });

    // Assert
    expect(emptyStart).toEqual({ status: "empty_file" });
    expect(result).toMatchObject({ status: "rejected", reason: "empty_file" });
  });

  it("refuses the 21st upload while 20 are waiting for their bytes", async () => {
    // Arrange
    const userId = await newUser();
    for (let counter = 0; counter < 20; counter += 1) {
      await startUpload({ userId, filename: `f${counter}.csv` });
    }

    // Act
    const refused = await initiateUpload({
      userId,
      purpose: "chat_attachment",
      filename: "one-more.csv",
      sizeBytes: 10,
      isBehindUploadFront: false,
    });
    const otherUser = await initiateUpload({
      userId: await newUser(),
      purpose: "chat_attachment",
      filename: "one-more.csv",
      sizeBytes: 10,
      isBehindUploadFront: false,
    });

    // Assert
    expect(refused).toEqual({ status: "too_many_pending" });
    expect(otherUser.status).toBe("started");
  });

  it("lets as many new uploads start as completes found no blob for waiting ones", async () => {
    // Arrange
    const userId = await newUser();
    const waiting: StartedUpload[] = [];
    for (let counter = 0; counter < 20; counter += 1) {
      waiting.push(await startUpload({ userId, filename: `f${counter}.csv` }));
    }
    const withoutBytes = waiting.slice(0, 3);

    // Act
    for (const { uploadId } of withoutBytes) {
      await completeUpload({ userId, uploadId });
    }
    for (let counter = 0; counter < withoutBytes.length; counter += 1) {
      await startUpload({ userId, filename: `again${counter}.csv` });
    }
    const refused = await initiateUpload({
      userId,
      purpose: "chat_attachment",
      filename: "one-more.csv",
      sizeBytes: 10,
      isBehindUploadFront: false,
    });

    // Assert
    expect(refused).toEqual({ status: "too_many_pending" });
  });

  it("releases no waiting upload when the store fails on complete", async () => {
    // Arrange
    const userId = await newUser();
    const waiting: StartedUpload[] = [];
    for (let counter = 0; counter < 20; counter += 1) {
      waiting.push(await startUpload({ userId, filename: `f${counter}.csv` }));
    }
    store.failNextCalls(1);

    // Act
    const failed = await completeUpload({
      userId,
      uploadId: waiting[0].uploadId,
    });
    const refused = await initiateUpload({
      userId,
      purpose: "chat_attachment",
      filename: "one-more.csv",
      sizeBytes: 10,
      isBehindUploadFront: false,
    });

    // Assert
    expect(failed).toEqual({ status: "store_unavailable" });
    expect(refused).toEqual({ status: "too_many_pending" });
  });

  it("is not found for another user's upload and leaves it pending", async () => {
    // Arrange
    const ownerId = await newUser();
    const strangerId = await newUser();
    const started = await startUpload({ userId: ownerId });
    await sendAsClient(started.request, CP1251_BYTES);

    // Act
    const result = await completeUpload({
      userId: strangerId,
      uploadId: started.uploadId,
    });

    // Assert
    expect(result).toEqual({ status: "not_found" });
    expect((await readUpload(started.uploadId)).status).toBe("pending");
    expect(store.pathnames()).toEqual([
      `u/${ownerId}/${started.uploadId}/data.csv`,
    ]);
  });

  it("says the bytes are not there while nothing was sent, and finishes once they are", async () => {
    // Arrange
    const userId = await newUser();
    const started = await startUpload({ userId });

    // Act
    const early = await completeUpload({ userId, uploadId: started.uploadId });
    const statusAfterEarly = (await readUpload(started.uploadId)).status;
    await sendAsClient(started.request, Buffer.from("a;b", "utf8"));
    const late = await completeUpload({ userId, uploadId: started.uploadId });

    // Assert
    expect(early).toEqual({ status: "bytes_not_there" });
    expect(statusAfterEarly).toBe("pending");
    expect(late.status).toBe("ready");
  });

  it("finishes after the token has expired when the blob is there", async () => {
    // Arrange
    const userId = await newUser();
    const started = await startUpload({ userId });
    await sendAsClient(started.request, Buffer.from("a;b", "utf8"));
    await db
      .update(upload)
      .set({ expiresAt: new Date(Date.now() - 60 * 60 * 1000) })
      .where(eq(upload.id, started.uploadId));

    // Act
    const result = await completeUpload({ userId, uploadId: started.uploadId });

    // Assert
    expect(result.status).toBe("ready");
  });

  it("keeps the row pending when the store fails, and a retry finishes", async () => {
    // Arrange
    const userId = await newUser();
    const started = await startUpload({ userId });
    await sendAsClient(started.request, Buffer.from("a;b", "utf8"));
    store.failNextCalls(1);

    // Act
    const failed = await completeUpload({ userId, uploadId: started.uploadId });
    const statusAfterFailure = (await readUpload(started.uploadId)).status;
    const retried = await completeUpload({
      userId,
      uploadId: started.uploadId,
    });

    // Assert
    expect(failed).toEqual({ status: "store_unavailable" });
    expect(statusAfterFailure).toBe("pending");
    expect(retried.status).toBe("ready");
  });
});

describe("a stored blob that breaks the rules", () => {
  it("refuses an oversized blob, keeps it until the cron, and refuses again without touching the store", async () => {
    // Arrange
    const userId = await newUser();
    const started = await startUpload({
      userId,
      filename: "scan.pdf",
      mediaType: "application/pdf",
    });
    const pathname = `u/${userId}/${started.uploadId}/scan.pdf`;
    // The fake store enforces the token, so the oversized blob is put there
    // the way a store that failed to enforce it would hold it.
    store.seed(
      pathname,
      Buffer.alloc(MAX_CHAT_ATTACHMENT_BYTES + 1),
      "application/pdf"
    );

    // Act
    const first = await completeUpload({ userId, uploadId: started.uploadId });
    const second = await completeUpload({ userId, uploadId: started.uploadId });

    // Assert: refused, the pathname stays taken so a second PUT is refused.
    expect(first).toEqual({
      status: "rejected",
      reason: "file_too_large",
      maxSizeBytes: MAX_CHAT_ATTACHMENT_BYTES,
    });
    expect(second).toEqual(first);
    expect(store.has(pathname)).toBe(true);
    expect(store.deletedUrls).toEqual([]);
    expect((await readUpload(started.uploadId)).status).toBe("rejected");
    const secondPut = await sendAsClient(started.request, Buffer.from("x"));
    expect(secondPut.status).toBe(400);

    // Act: a day later
    await ageUpload(started.uploadId, 2);
    await cleanupStaleUploads(new Date());

    // Assert
    expect(store.has(pathname)).toBe(false);
    expect(await readUpload(started.uploadId)).toBeUndefined();
  });

  it("refuses a blob of another type and keeps it for the cron", async () => {
    // Arrange
    const userId = await newUser();
    const started = await startUpload({
      userId,
      filename: "scan.pdf",
      mediaType: "application/pdf",
    });
    const pathname = `u/${userId}/${started.uploadId}/scan.pdf`;
    store.seed(pathname, Buffer.from("not a pdf"), "text/html");

    // Act
    const result = await completeUpload({
      userId,
      uploadId: started.uploadId,
    });

    // Assert
    expect(result).toMatchObject({
      status: "rejected",
      reason: "unsupported_type",
    });
    expect(store.has(pathname)).toBe(true);
  });
});

describe("project files from uploads", () => {
  const readyProjectUpload = async (userId: string): Promise<string> => {
    const started = await startUpload({
      userId,
      purpose: "project_file",
      filename: "brief.pdf",
      mediaType: "application/pdf",
    });
    await sendAsClient(started.request, Buffer.from("%PDF-1.4"));
    const completed = await completeUpload({
      userId,
      uploadId: started.uploadId,
    });
    if (completed.status !== "ready") {
      throw new Error(`Expected a ready upload, got ${completed.status}`);
    }

    return started.uploadId;
  };

  it("makes one file when the same upload is attached twice", async () => {
    // Arrange
    const userId = await newUser();
    const projectId = await seedProject({ userId });
    const uploadId = await readyProjectUpload(userId);

    // Act
    const first = await attachUploadToProject({ userId, projectId, uploadId });
    const second = await attachUploadToProject({ userId, projectId, uploadId });

    // Assert
    if (first.status !== "attached" || second.status !== "attached") {
      throw new Error("Expected both calls to attach");
    }
    expect(second.file.id).toBe(first.file.id);
    expect(first.file).toMatchObject({
      name: "brief.pdf",
      mimeType: "application/pdf",
      size: 8,
      uploadId,
    });
    const rows = await db
      .select()
      .from(projectFile)
      .where(eq(projectFile.projectId, projectId));
    expect(rows).toHaveLength(1);
  });

  it("makes one file when the same upload is attached twice at once", async () => {
    // Arrange
    const userId = await newUser();
    const projectId = await seedProject({ userId });
    const uploadId = await readyProjectUpload(userId);

    // Act
    const [first, second] = await Promise.all([
      attachUploadToProject({ userId, projectId, uploadId }),
      attachUploadToProject({ userId, projectId, uploadId }),
    ]);

    // Assert
    expect([first.status, second.status]).toEqual(["attached", "attached"]);
    const rows = await db
      .select()
      .from(projectFile)
      .where(eq(projectFile.projectId, projectId));
    expect(rows).toHaveLength(1);
  });

  it("does not attach an upload to a second project, another user's upload, or a chat upload", async () => {
    // Arrange
    const userId = await newUser();
    const strangerId = await newUser();
    const projectId = await seedProject({ userId });
    const otherProjectId = await seedProject({ userId });
    const strangerProjectId = await seedProject({ userId: strangerId });
    const uploadId = await readyProjectUpload(userId);
    await attachUploadToProject({ userId, projectId, uploadId });
    const chatUpload = await startUpload({ userId, filename: "a.csv" });
    await sendAsClient(chatUpload.request, Buffer.from("a"));
    await completeUpload({ userId, uploadId: chatUpload.uploadId });

    // Act
    const toSecondProject = await attachUploadToProject({
      userId,
      projectId: otherProjectId,
      uploadId,
    });
    const byStranger = await attachUploadToProject({
      userId: strangerId,
      projectId: strangerProjectId,
      uploadId,
    });
    const chatUploadToProject = await attachUploadToProject({
      userId,
      projectId: otherProjectId,
      uploadId: chatUpload.uploadId,
    });

    // Assert
    expect(toSecondProject).toEqual({ status: "upload_unavailable" });
    expect(byStranger).toEqual({ status: "upload_unavailable" });
    expect(chatUploadToProject).toEqual({ status: "upload_unavailable" });
  });

  it("does not attach an upload again after its file was deleted behind the API's back", async () => {
    // Arrange
    const userId = await newUser();
    const projectId = await seedProject({ userId });
    const uploadId = await readyProjectUpload(userId);
    const attached = await attachUploadToProject({
      userId,
      projectId,
      uploadId,
    });
    if (attached.status !== "attached") {
      throw new Error("Expected the upload to attach");
    }
    // What the legacy delete route does: the file row goes, the Upload stays.
    await db.delete(projectFile).where(eq(projectFile.id, attached.file.id));

    // Act
    const again = await attachUploadToProject({ userId, projectId, uploadId });

    // Assert
    expect(again).toEqual({ status: "upload_unavailable" });
    expect((await readUpload(uploadId)).attachedAt).toBeInstanceOf(Date);
    const rows = await db
      .select()
      .from(projectFile)
      .where(eq(projectFile.projectId, projectId));
    expect(rows).toHaveLength(0);
  });

  it("does not attach an upload again after its project was deleted", async () => {
    // Arrange
    const userId = await newUser();
    const projectId = await seedProject({ userId });
    const otherProjectId = await seedProject({ userId });
    const uploadId = await readyProjectUpload(userId);
    await attachUploadToProject({ userId, projectId, uploadId });
    await db.execute(
      sql`DELETE FROM "Project" WHERE "id" = ${projectId}::uuid`
    );

    // Act
    const again = await attachUploadToProject({
      userId,
      projectId: otherProjectId,
      uploadId,
    });

    // Assert
    expect(again).toEqual({ status: "upload_unavailable" });
  });

  it("does not attach an upload that is still pending", async () => {
    // Arrange
    const userId = await newUser();
    const projectId = await seedProject({ userId });
    const started = await startUpload({
      userId,
      purpose: "project_file",
      filename: "brief.pdf",
      mediaType: "application/pdf",
    });

    // Act
    const result = await attachUploadToProject({
      userId,
      projectId,
      uploadId: started.uploadId,
    });

    // Assert
    expect(result).toEqual({ status: "upload_unavailable" });
  });

  it("deletes the file and its upload row, queues the blob, and the upload cannot be attached again", async () => {
    // Arrange
    const userId = await newUser();
    const projectId = await seedProject({ userId });
    const uploadId = await readyProjectUpload(userId);
    const attached = await attachUploadToProject({
      userId,
      projectId,
      uploadId,
    });
    if (attached.status !== "attached") {
      throw new Error("Expected the upload to attach");
    }

    // Act
    const deleted = await deleteProjectFileForUser({
      userId,
      projectId,
      fileId: attached.file.id,
    });
    const replay = await attachUploadToProject({ userId, projectId, uploadId });

    // Assert
    expect(deleted).toEqual({ status: "deleted" });
    expect(replay).toEqual({ status: "upload_unavailable" });
    expect(await readUpload(uploadId)).toBeUndefined();
    await deleteQueuedBlobs(new Date(Date.now() + MILLISECONDS_PER_DAY));
    expect(store.pathnames()).toEqual([]);
  });
});

describe("the hourly cleanup of unfinished uploads", () => {
  it("deletes old pending and rejected uploads with their blobs, and only those", async () => {
    // Arrange
    const userId = await newUser();
    const oldPending = await startUpload({
      userId,
      filename: "old-pending.csv",
    });
    await sendAsClient(oldPending.request, Buffer.from("a"));
    const oldRejected = await startUpload({
      userId,
      filename: "old-rejected.pdf",
      mediaType: "application/pdf",
    });
    store.seed(
      `u/${userId}/${oldRejected.uploadId}/old-rejected.pdf`,
      Buffer.from("x"),
      "text/html"
    );
    await completeUpload({ userId, uploadId: oldRejected.uploadId });
    const oldReady = await startUpload({ userId, filename: "old-ready.csv" });
    await sendAsClient(oldReady.request, Buffer.from("a"));
    await completeUpload({ userId, uploadId: oldReady.uploadId });
    const recentPending = await startUpload({ userId, filename: "recent.csv" });
    await sendAsClient(recentPending.request, Buffer.from("a"));
    await ageUpload(oldPending.uploadId, 2);
    await ageUpload(oldRejected.uploadId, 2);
    await ageUpload(oldReady.uploadId, 30);

    // Act
    const result = await cleanupStaleUploads(new Date());

    // Assert
    expect(result).toEqual({ deleted: 2, skipped: 0 });
    expect(await readUpload(oldPending.uploadId)).toBeUndefined();
    expect(await readUpload(oldRejected.uploadId)).toBeUndefined();
    expect((await readUpload(oldReady.uploadId)).status).toBe("ready");
    expect((await readUpload(recentPending.uploadId)).status).toBe("pending");
    expect(store.pathnames().sort()).toEqual(
      [
        `u/${userId}/${oldReady.uploadId}/old-ready.csv`,
        `u/${userId}/${recentPending.uploadId}/recent.csv`,
      ].sort()
    );
  });

  it("keeps a pending upload for an hour and a rejected one for a day", async () => {
    // Arrange
    const userId = await newUser();
    const pendingHalfHourOld = await startUpload({ userId, filename: "a.csv" });
    const pendingTwoHoursOld = await startUpload({ userId, filename: "b.csv" });
    const rejectedTwoHoursOld = await startUpload({
      userId,
      filename: "c.csv",
    });
    const rejectedTwoDaysOld = await startUpload({ userId, filename: "d.csv" });
    await ageUploadByMinutes(pendingHalfHourOld.uploadId, 30);
    await ageUploadByMinutes(pendingTwoHoursOld.uploadId, 120);
    for (const rejected of [rejectedTwoHoursOld, rejectedTwoDaysOld]) {
      await db
        .update(upload)
        .set({ status: "rejected", rejectionReason: "unsupported_type" })
        .where(eq(upload.id, rejected.uploadId));
    }
    await ageUploadByMinutes(rejectedTwoHoursOld.uploadId, 120);
    await ageUpload(rejectedTwoDaysOld.uploadId, 2);

    // Act
    const result = await cleanupStaleUploads(new Date());

    // Assert
    expect(result).toEqual({ deleted: 2, skipped: 0 });
    expect(await readUpload(pendingHalfHourOld.uploadId)).toBeDefined();
    expect(await readUpload(pendingTwoHoursOld.uploadId)).toBeUndefined();
    expect(await readUpload(rejectedTwoHoursOld.uploadId)).toBeDefined();
    expect(await readUpload(rejectedTwoDaysOld.uploadId)).toBeUndefined();
  });

  it("keeps a row whose blob cannot be deleted for the next run", async () => {
    // Arrange
    const userId = await newUser();
    const stuck = await startUpload({ userId });
    await sendAsClient(stuck.request, Buffer.from("a"));
    await ageUpload(stuck.uploadId, 2);
    store.failNextCalls(1);

    // Act
    const firstRun = await cleanupStaleUploads(new Date());
    const secondRun = await cleanupStaleUploads(new Date());

    // Assert
    expect(firstRun).toEqual({ deleted: 0, skipped: 1 });
    expect(secondRun).toEqual({ deleted: 1, skipped: 0 });
    expect(await readUpload(stuck.uploadId)).toBeUndefined();
    expect(store.pathnames()).toEqual([]);
  });

  it("runs from the cron route and reports the count", async () => {
    // Arrange
    const userId = await newUser();
    const stale = await startUpload({ userId });
    await ageUpload(stale.uploadId, 2);

    // Act
    const response = await runCleanupCron(
      new Request("http://localhost/api/cron/cleanup-payment-intents", {
        headers: { authorization: `Bearer ${CRON_SECRET}` },
      })
    );
    const body = (await response.json()) as {
      deletedUploads: number | null;
      skippedUploads: number | null;
    };

    // Assert
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ deletedUploads: 1, skippedUploads: 0 });
    expect(await readUpload(stale.uploadId)).toBeUndefined();
  });
});

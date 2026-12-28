import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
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

import { db } from "@/server/db/connection";
import {
  blobDeletion,
  chat,
  document,
  integrationAction,
  memory,
  memoryFact,
  message,
  project,
  projectFile,
  upload,
} from "@/server/db/schema";
import { deleteAllChatsForUser } from "@/server/modules/chat/delete-all-chats";
import { deleteChatForUser } from "@/server/modules/chat/delete-chat";
import { deleteTrailingMessagesForUser } from "@/server/modules/chat/delete-trailing-messages";
import { deleteAllChatsByUserId } from "@/server/modules/chat/queries/delete-all-chats-by-user-id";
import { deleteChatById } from "@/server/modules/chat/queries/delete-chat-by-id";
import { removeMessagesFrom } from "@/server/modules/chat/remove-messages-from";
import {
  deleteUsers,
  seedProject,
  seedUser,
} from "@/server/modules/projects/__integration__/seed-project-data";
import { deleteProjectForUser } from "@/server/modules/projects/delete-project-for-user";
import { deleteProject } from "@/server/modules/projects/queries/delete-project";
import { deleteProjectFileRecord } from "@/server/modules/projects/queries/delete-project-file-record";
import {
  deleteQueuedBlobs,
  MAX_DELETION_ATTEMPTS,
  UNOWNED_PER_BATCH,
} from "@/server/modules/uploads/delete-queued-blobs";
import {
  findDeletionWarnings,
  findOrphanBlobs,
} from "@/server/modules/uploads/find-orphan-blobs";
import { queueBlobDeletions } from "@/server/modules/uploads/queries/blob-deletions";
import { buildReferencedNeedlesQuery } from "@/server/modules/uploads/queries/blob-references";
import { queueUnsavedMessageBlobs } from "@/server/modules/uploads/queue-unsaved-message-blobs";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import {
  type FakeBlobStore,
  PUBLIC_BLOB_HOST,
  startFakeBlobStore,
  TEST_BLOB_TOKEN,
} from "./fake-blob-store";

const HOUR_MS = 60 * 60 * 1000;
const STORE_HOST = new URL(PUBLIC_BLOB_HOST).host;
const PERCENT_ESCAPE = /%[0-9A-F]{2}/g;

let store: FakeBlobStore;
const createdUserIds: string[] = [];

const later = (hours = 2): Date => new Date(Date.now() + hours * HOUR_MS);
const urlOf = (pathname: string): string => `${PUBLIC_BLOB_HOST}/${pathname}`;

const seedBlob = (pathname: string): string => {
  store.seed(pathname, Buffer.from("x"), "image/png");

  return urlOf(pathname);
};

/** A name as the store makes it: with a random suffix. */
const suffixed = (name: string): string =>
  `${name}-${randomUUID().replaceAll("-", "")}.png`;

const newUser = async (): Promise<string> => {
  const userId = await seedUser();
  createdUserIds.push(userId);

  return userId;
};

const newUpload = (userId: string): string =>
  seedBlob(`u/${userId}/${randomUUID()}/photo.png`);

const seedChat = async (userId: string): Promise<string> => {
  const [row] = await db
    .insert(chat)
    .values({ userId, title: "t", createdAt: new Date() })
    .returning({ id: chat.id });

  return row.id;
};

const seedMessage = async (
  chatId: string,
  parts: unknown[],
  createdAt = new Date()
): Promise<string> => {
  const [row] = await db
    .insert(message)
    .values({ chatId, role: "user", parts, attachments: [], createdAt })
    .returning({ id: message.id });

  return row.id;
};

const filePart = (url: string) => ({ type: "file", url });

const seedChatWith = async (userId: string, url: string): Promise<string> => {
  const chatId = await seedChat(userId);
  await seedMessage(chatId, [filePart(url)]);

  return chatId;
};

const queuedUrls = async (userId: string): Promise<string[]> => {
  const rows = await db
    .select({ url: blobDeletion.url })
    .from(blobDeletion)
    .where(eq(blobDeletion.userId, userId));

  return rows.map(({ url }) => url);
};

const exists = (url: string): boolean =>
  store.has(url.slice(PUBLIC_BLOB_HOST.length + 1));

beforeAll(async () => {
  store = await startFakeBlobStore();
});

beforeEach(async () => {
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", TEST_BLOB_TOKEN);
  vi.stubEnv("VERCEL_BLOB_API_URL", store.apiUrl);
  vi.stubEnv("VERCEL_BLOB_RETRIES", "0");
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.spyOn(console, "warn").mockReturnValue(undefined);
  store.clear();
  await db.delete(blobDeletion);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await db.delete(blobDeletion);
  await deleteUsers(createdUserIds);
  await store.close();
  await closeDatabaseConnection();
});

describe("deleting a chat", () => {
  it.each([
    [
      "v1",
      (userId: string, chatId: string) => deleteChatForUser({ userId, chatId }),
    ],
    [
      "legacy",
      (_userId: string, chatId: string) => deleteChatById({ id: chatId }),
    ],
  ])(
    "queues its files and deletes them an hour later (%s)",
    async (_, drop) => {
      // Arrange
      const userId = await newUser();
      const url = newUpload(userId);
      const chatId = await seedChatWith(userId, url);

      // Act
      await drop(userId, chatId);
      const early = await deleteQueuedBlobs(new Date());
      const due = await deleteQueuedBlobs(later());

      // Assert
      expect(early.deletedCount).toBe(0);
      expect(due).toMatchObject({
        deletedCount: 1,
        keptCount: 0,
        failedCount: 0,
      });
      expect(exists(url)).toBe(false);
      expect(await queuedUrls(userId)).toEqual([]);
    }
  );

  it("removes the Upload and Document rows of the deleted files", async () => {
    // Arrange
    const userId = await newUser();
    const uploadId = randomUUID();
    const pathname = `u/${userId}/${uploadId}/notes.txt`;
    seedBlob(pathname);
    const normalised = seedBlob(`u/${userId}/${uploadId}/normalized/notes.txt`);
    const generated = seedBlob(`generated-${randomUUID()}.png`);
    await db.insert(upload).values({
      id: uploadId,
      userId,
      purpose: "chat_attachment",
      status: "ready",
      pathname,
      filename: "notes.txt",
      declaredMediaType: "text/plain",
      declaredSizeBytes: 1,
      maxSizeBytes: 10,
      expiresAt: new Date(),
      url: normalised,
    });
    await db.insert(document).values({
      userId,
      title: "d",
      content: generated,
      kind: "image",
      createdAt: new Date(),
    });
    const chatId = await seedChat(userId);
    await seedMessage(chatId, [
      filePart(normalised),
      { type: "tool-generateImage", output: { imageUrl: generated } },
    ]);

    // Act
    await deleteChatForUser({ userId, chatId });
    await deleteQueuedBlobs(later());

    // Assert
    expect(store.pathnames()).toEqual([]);
    expect(
      await db.select().from(upload).where(eq(upload.userId, userId))
    ).toEqual([]);
    expect(
      await db.select().from(document).where(eq(document.userId, userId))
    ).toEqual([]);
  });

  it("keeps a file another chat of the user still shows", async () => {
    // Arrange
    const userId = await newUser();
    const url = newUpload(userId);
    const chatId = await seedChatWith(userId, url);
    await seedChatWith(userId, url);

    // Act
    await deleteChatForUser({ userId, chatId });
    const result = await deleteQueuedBlobs(later());

    // Assert
    expect(result).toMatchObject({
      deletedCount: 0,
      keptCount: 1,
      failedCount: 0,
    });
    expect(exists(url)).toBe(true);
    expect(await queuedUrls(userId)).toEqual([]);
  });

  it.each([
    ["delete all (v1)", (userId: string) => deleteAllChatsForUser({ userId })],
    [
      "delete all (legacy)",
      (userId: string) => deleteAllChatsByUserId({ userId }),
    ],
  ])("deletes a file shared only by deleted chats: %s", async (_, drop) => {
    const userId = await newUser();
    const url = newUpload(userId);
    await seedChatWith(userId, url);
    await seedChatWith(userId, url);

    await drop(userId);
    await deleteQueuedBlobs(later());

    expect(exists(url)).toBe(false);
  });
});

describe("a forged address", () => {
  it("never deletes another user's upload", async () => {
    const owner = await newUser();
    const attacker = await newUser();
    const url = newUpload(owner);
    const chatId = await seedChatWith(attacker, url);

    await deleteChatForUser({ userId: attacker, chatId });
    await deleteQueuedBlobs(later());

    expect(exists(url)).toBe(true);
  });

  it("does not lose the owner's own deletion of the same file", async () => {
    const owner = await newUser();
    const attacker = await newUser();
    const url = newUpload(owner);
    const attackerChat = await seedChatWith(attacker, url);
    const ownerChat = await seedChatWith(owner, url);

    await deleteChatForUser({ userId: attacker, chatId: attackerChat });
    await deleteChatForUser({ userId: owner, chatId: ownerChat });
    await deleteQueuedBlobs(later());

    expect(exists(url)).toBe(false);
  });

  it.each([
    ["a generated file", "generated", true],
    ["an old upload", "old-photo", false],
  ])("never deletes %s another user still shows", async (_, prefix, hasDoc) => {
    const owner = await newUser();
    const attacker = await newUser();
    const url = seedBlob(suffixed(prefix));
    await seedChatWith(owner, url);
    if (hasDoc) {
      await db.insert(document).values({
        userId: owner,
        title: "d",
        content: url,
        kind: "image",
        createdAt: new Date(),
      });
    }
    const chatId = await seedChatWith(attacker, url);

    await deleteChatForUser({ userId: attacker, chatId });
    await deleteQueuedBlobs(later());

    expect(exists(url)).toBe(true);
  });

  it("deletes an old upload nobody else refers to", async () => {
    const userId = await newUser();
    const url = seedBlob(suffixed("old"));
    const chatId = await seedChatWith(userId, url);

    await deleteChatForUser({ userId, chatId });
    await deleteQueuedBlobs(later());

    expect(exists(url)).toBe(false);
  });
});

describe("editing a message", () => {
  it.each([
    [
      "v1",
      (userId: string, chatId: string, messageId: string) =>
        removeMessagesFrom({ userId, chatId, messageId }),
    ],
    [
      "server action",
      (userId: string, _chatId: string, messageId: string) =>
        deleteTrailingMessagesForUser({ userId, messageId }),
    ],
  ])("keeps the attachment that was sent again (%s)", async (_, drop) => {
    // Arrange
    const userId = await newUser();
    const kept = newUpload(userId);
    const dropped = newUpload(userId);
    const chatId = await seedChat(userId);
    const messageId = await seedMessage(chatId, [
      filePart(kept),
      filePart(dropped),
    ]);

    // Act
    await drop(userId, chatId, messageId);
    await deleteQueuedBlobs(later());
    const isThereAfterHours = exists(dropped);
    await seedMessage(chatId, [filePart(kept)]);
    await deleteQueuedBlobs(later(24 * 8));

    // Assert: a retry hours later still finds its file.
    expect(isThereAfterHours).toBe(true);
    expect(exists(kept)).toBe(true);
    expect(exists(dropped)).toBe(false);
  });
});

describe("a respelled address", () => {
  const respell = (url: string): string =>
    url.replace(PERCENT_ESCAPE, (code) => code.toLowerCase());

  it.each([
    ["lower-case escapes", respell],
    ["an escaped letter", (url: string) => url.replace("/old", "/%6Fld")],
    [
      "an escaped letter of the suffix",
      (url: string) => url.replace("-a", "-%61"),
    ],
  ])("does not hide a live reference: %s", async (_case, spell) => {
    // Arrange: the owner's old upload, and an attacker's respelled copy.
    const owner = await newUser();
    const attacker = await newUser();
    const url = seedBlob(
      `old%20%D0%B0-a${randomUUID().replaceAll("-", "")}.png`
    );
    await seedChatWith(owner, url);
    const chatId = await seedChatWith(attacker, spell(url));

    // Act
    await deleteChatForUser({ userId: attacker, chatId });
    await deleteQueuedBlobs(later());

    // Assert
    expect(exists(url)).toBe(true);
    expect(store.deletedUrls).toEqual([]);
  });

  it("keeps an old file that has no random suffix", async () => {
    const userId = await newUser();
    const url = seedBlob("report.png");
    const chatId = await seedChatWith(userId, url);

    await deleteChatForUser({ userId, chatId });
    const result = await deleteQueuedBlobs(later());

    expect(result.keptCount).toBe(1);
    expect(exists(url)).toBe(true);
  });
});

describe("a URL that could poison the queue", () => {
  it.each([
    ["a malformed escape", `${PUBLIC_BLOB_HOST}/a%zz.png`],
    ["an escaped NUL", `${PUBLIC_BLOB_HOST}/a%00.png`],
    ["a very long name", `${PUBLIC_BLOB_HOST}/${"a".repeat(5000)}.png`],
  ])("is not queued, and the chat is deleted: %s", async (_case, bad) => {
    const userId = await newUser();
    const good = newUpload(userId);
    const chatId = await seedChat(userId);
    await seedMessage(chatId, [filePart(good), filePart(bad)]);

    const deleted = await deleteChatForUser({ userId, chatId });

    expect(deleted).toEqual({ status: "deleted" });
    expect(await queuedUrls(userId)).toEqual([good]);
  });

  it("queues the URL before a NUL character", async () => {
    const userId = await newUser();
    const url = newUpload(userId);
    const chatId = await seedChat(userId);
    await seedMessage(chatId, [{ type: "text", text: `${url}\u0000tail` }]);

    await deleteChatForUser({ userId, chatId });

    expect(await queuedUrls(userId)).toEqual([url]);
  });

  it("never blocks the deletion when the queue refuses the rows", async () => {
    // Arrange
    const userId = await newUser();
    const chatId = await seedChatWith(userId, newUpload(userId));
    await db.execute(sql`
      CREATE OR REPLACE FUNCTION refuse_blob_deletion() RETURNS trigger AS
      $$ BEGIN RAISE EXCEPTION 'refused for the test'; END $$ LANGUAGE plpgsql`);
    await db.execute(sql`
      CREATE TRIGGER refuse_blob_deletion BEFORE INSERT ON "BlobDeletion"
      FOR EACH ROW EXECUTE FUNCTION refuse_blob_deletion()`);

    try {
      // Act
      const deleted = await deleteChatForUser({ userId, chatId });

      // Assert
      expect(deleted).toEqual({ status: "deleted" });
      expect(await db.select().from(chat).where(eq(chat.id, chatId))).toEqual(
        []
      );
    } finally {
      await db.execute(sql`DROP FUNCTION refuse_blob_deletion CASCADE`);
    }
  });

  it("does not spoil the batch when the store refuses one URL", async () => {
    const userId = await newUser();
    const chatId = await seedChat(userId);
    const urls = Array.from({ length: 3 }, () => newUpload(userId));
    await seedMessage(chatId, urls.map(filePart));
    await deleteChatForUser({ userId, chatId });
    // The batch and then the first single delete fail.
    store.failNextCalls(2);

    const result = await deleteQueuedBlobs(later());

    expect(result).toMatchObject({
      deletedCount: 2,
      failedCount: 1,
      givenUpCount: 0,
      isStoreDown: false,
    });
    expect(urls.filter(exists)).toHaveLength(1);
  });

  it("does not let many unowned files hold up the rest", async () => {
    const userId = await newUser();
    const chatId = await seedChat(userId);
    const unowned = Array.from({ length: UNOWNED_PER_BATCH + 5 }, () =>
      seedBlob(suffixed("old"))
    );
    await seedMessage(chatId, unowned.map(filePart));
    await deleteChatForUser({ userId, chatId });

    const first = await deleteQueuedBlobs(later(2));
    const second = await deleteQueuedBlobs(later(4));

    expect(first.deletedCount).toBe(UNOWNED_PER_BATCH);
    expect(second.deletedCount).toBe(5);
  });
});

describe("a memory fact", () => {
  it("keeps the file it links to", async () => {
    const userId = await newUser();
    const url = newUpload(userId);
    const chatId = await seedChatWith(userId, url);
    const [account] = await db
      .insert(memory)
      .values({ userId })
      .returning({ id: memory.id });
    await db.insert(memoryFact).values({
      memoryId: account.id,
      text: url.slice(0, 240),
      kind: "fact",
      origin: "user",
    });

    await deleteChatForUser({ userId, chatId });
    await deleteQueuedBlobs(later());

    expect(exists(url)).toBe(true);
  });
});

/** What "copy image address" gives for a thumbnail. */
const optimizerLink = (url: string): string =>
  `https://gipiti.ru/_next/image?url=${encodeURIComponent(url)}&w=128&q=75`;

describe("a percent-encoded link", () => {
  it.each([
    ["an upload", (userId: string) => newUpload(userId)],
    ["an old upload", () => seedBlob(suffixed("photo"))],
    [
      "an old upload with an odd extension",
      () => seedBlob(`${suffixed("a")}.c++`),
    ],
  ])("keeps %s", async (_case, make) => {
    const userId = await newUser();
    const url = make(userId);
    const doomed = await seedChatWith(userId, url);
    const other = await seedChat(userId);
    await seedMessage(other, [{ type: "text", text: optimizerLink(url) }]);

    await deleteChatForUser({ userId, chatId: doomed });
    await deleteQueuedBlobs(later());

    expect(exists(url)).toBe(true);
  });

  it("is a reference for the orphan script too", async () => {
    const userId = await newUser();
    const uploaded = newUpload(userId);
    const old = seedBlob(suffixed("my%20photo"));
    const chatId = await seedChat(userId);
    await seedMessage(chatId, [
      { type: "text", text: optimizerLink(uploaded) },
      { type: "text", text: optimizerLink(old) },
    ]);

    const report = await findOrphanBlobs({
      database: db,
      storeHost: STORE_HOST,
      now: later(24 * 8),
      listPage: async () => ({
        blobs: [uploaded, old].map((url) => ({
          url,
          size: 1,
          uploadedAt: new Date(),
        })),
      }),
    });

    expect(report.orphans).toEqual([]);
  });
});

describe("other places that hold a link", () => {
  it("keeps a file named in a project description", async () => {
    const userId = await newUser();
    const url = newUpload(userId);
    const chatId = await seedChatWith(userId, url);
    const projectId = await seedProject({ userId });
    await db
      .update(project)
      .set({ description: url })
      .where(eq(project.id, projectId));

    await deleteChatForUser({ userId, chatId });
    await deleteQueuedBlobs(later());

    expect(exists(url)).toBe(true);
  });

  it.each(["resultSummary", "targetLabels", "servicePrompt"] as const)(
    "keeps a file named in the %s of an integration action",
    async (column) => {
      const userId = await newUser();
      const url = newUpload(userId);
      const chatId = await seedChatWith(userId, url);
      const keptChatId = await seedChat(userId);
      const values = {
        resultSummary: url,
        targetLabels: { id: url },
        servicePrompt: { message: url } as never,
      };
      await db.insert(integrationAction).values({
        userId,
        chatId: keptChatId,
        provider: "linear",
        toolName: "t",
        toolArguments: {},
        expiresAt: new Date(),
        [column]: values[column],
      });

      await deleteChatForUser({ userId, chatId });
      await deleteQueuedBlobs(later());

      expect(exists(url)).toBe(true);
    }
  );
});

describe("a file queued again while the run is busy", () => {
  const queueDue = async () => {
    const userId = await newUser();
    const url = newUpload(userId);
    await deleteChatForUser({
      userId,
      chatId: await seedChatWith(userId, url),
    });

    return { userId, url };
  };

  /** What a retry does: the row gets another week. */
  const retry = (userId: string, url: string) =>
    queueBlobDeletions([{ userId, url }], db, 7 * 24 * HOUR_MS);

  it("is kept when queued again during the reference search", async () => {
    const { userId, url } = await queueDue();
    // Holds the run between its claim and its check of the references.
    const connection = await db.$client.reserve();
    await connection`BEGIN`;
    await connection`LOCK TABLE "Document" IN ACCESS EXCLUSIVE MODE`;

    const run = deleteQueuedBlobs(later());
    await new Promise((resolve) => setTimeout(resolve, 500));
    await retry(userId, url);
    await connection`COMMIT`;
    connection.release();
    const result = await run;

    expect(result.deletedCount).toBe(0);
    expect(exists(url)).toBe(true);
    expect(await queuedUrls(userId)).toEqual([url]);
  });

  it("is kept when queued again before its turn in the one-by-one path", async () => {
    const { userId, url } = await queueDue();
    store.setDelayMs(500);
    store.failNextCalls(1);

    const run = deleteQueuedBlobs(later());
    await vi.waitFor(() => expect(store.inFlightRequests()).toBeGreaterThan(0));
    await retry(userId, url);
    const result = await run;

    expect(result.deletedCount).toBe(0);
    expect(exists(url)).toBe(true);
    expect(await queuedUrls(userId)).toEqual([url]);
  });
});

describe("findDeletionWarnings", () => {
  const report = {
    scannedCount: 1000,
    scannedBytes: 1000,
    orphans: [],
    orphanBytes: 0,
    referencedCount: 900,
    matchedCount: 900,
  };

  it("is silent for a small share and a database that knows the store", () => {
    expect(findDeletionWarnings(report)).toEqual([]);
  });

  it.each([
    ["too many bytes", { orphanBytes: 301 }],
    ["few known files", { matchedCount: 10, referencedCount: 10 }],
    ["references of another store", { referencedCount: 5000 }],
  ])("warns about %s", (_case, change) => {
    expect(findDeletionWarnings({ ...report, ...change })).not.toEqual([]);
  });
});

describe("deleting a project or its file", () => {
  const seedFile = async (userId: string, projectId: string) => {
    const pathname = `projects/${projectId}/${randomUUID()}-a.pdf`;
    const url = seedBlob(pathname);
    const [row] = await db
      .insert(projectFile)
      .values({
        projectId,
        userId,
        name: "a.pdf",
        size: 1,
        mimeType: "application/pdf",
        blobUrl: url,
        pathname,
      })
      .returning({ id: projectFile.id });

    return { url, fileId: row.id };
  };

  it.each([
    [
      "v1",
      (userId: string, projectId: string) =>
        deleteProjectForUser({ userId, projectId }),
    ],
    [
      "legacy",
      (userId: string, projectId: string) =>
        deleteProject({ userId, id: projectId }),
    ],
  ])("deletes the files of a deleted project (%s)", async (_, drop) => {
    const userId = await newUser();
    const projectId = await seedProject({ userId });
    const { url } = await seedFile(userId, projectId);

    await drop(userId, projectId);
    await deleteQueuedBlobs(later());

    expect(exists(url)).toBe(false);
  });

  it("queues the file of a legacy file delete", async () => {
    const userId = await newUser();
    const projectId = await seedProject({ userId });
    const { url, fileId } = await seedFile(userId, projectId);

    await deleteProjectFileRecord({ id: fileId, userId });
    await deleteQueuedBlobs(later());

    expect(exists(url)).toBe(false);
  });

  it("queues nothing of another user's project", async () => {
    const owner = await newUser();
    const attacker = await newUser();
    const projectId = await seedProject({ userId: owner });
    await seedFile(owner, projectId);

    await deleteProjectForUser({ userId: attacker, projectId });

    expect(await queuedUrls(attacker)).toEqual([]);
  });
});

describe("an answer that will never be stored", () => {
  it("queues its files once the chat is gone, not while it is there", async () => {
    const userId = await newUser();
    const chatId = await seedChat(userId);
    const url = seedBlob(`generated-${randomUUID()}.png`);
    const values = [filePart(url)];
    const input = { userId, chatId, values, onlyIfChatIsGone: true };

    await queueUnsavedMessageBlobs(input);
    const whileThere = await queuedUrls(userId);
    await deleteChatForUser({ userId, chatId });
    await queueUnsavedMessageBlobs(input);

    expect(whileThere).toEqual([]);
    expect(await queuedUrls(userId)).toEqual([url]);
  });
});

describe("a store failure", () => {
  const queueOne = async () => {
    const userId = await newUser();
    const url = newUpload(userId);
    const chatId = await seedChatWith(userId, url);
    await deleteChatForUser({ userId, chatId });

    return { userId, url };
  };

  it("keeps the row and tries again after a delay", async () => {
    const { userId, url } = await queueOne();
    // The batch, then the single delete.
    store.failNextCalls(2);

    const failed = await deleteQueuedBlobs(later(2));
    const tooSoon = await deleteQueuedBlobs(later(2.5));
    const retried = await deleteQueuedBlobs(later(4));

    expect(failed).toMatchObject({ failedCount: 1, isStoreDown: false });
    expect(tooSoon.deletedCount).toBe(0);
    expect(retried.deletedCount).toBe(1);
    expect(exists(url)).toBe(false);
    expect(await queuedUrls(userId)).toEqual([]);
  });

  it("gives up after the last attempt and keeps the row", async () => {
    const { userId, url } = await queueOne();
    await db.update(blobDeletion).set({ attempts: MAX_DELETION_ATTEMPTS - 1 });
    // The batch, then the single delete.
    store.failNextCalls(2);

    const last = await deleteQueuedBlobs(later(2));
    const afterwards = await deleteQueuedBlobs(later(24 * 30));

    expect(last.givenUpCount).toBe(1);
    expect(afterwards.deletedCount).toBe(0);
    expect(exists(url)).toBe(true);
    expect(await queuedUrls(userId)).toEqual([url]);
  });
});

describe("a store that refuses everything", () => {
  it("is reported as down", async () => {
    const userId = await newUser();
    const chatId = await seedChat(userId);
    await seedMessage(chatId, [
      filePart(newUpload(userId)),
      filePart(newUpload(userId)),
    ]);
    await deleteChatForUser({ userId, chatId });
    store.failNextCalls(100);

    const result = await deleteQueuedBlobs(later());

    expect(result).toMatchObject({ failedCount: 2, isStoreDown: true });
  });
});

describe("two runs at once", () => {
  it("delete each file once", async () => {
    const userId = await newUser();
    const chatId = await seedChat(userId);
    const urls = Array.from({ length: 150 }, () => newUpload(userId));
    await seedMessage(chatId, urls.map(filePart));
    await deleteChatForUser({ userId, chatId });

    const now = later();
    const [first, second] = await Promise.all([
      deleteQueuedBlobs(now),
      deleteQueuedBlobs(now),
    ]);

    expect(first.deletedCount + second.deletedCount).toBe(150);
    expect(urls.filter(exists)).toEqual([]);
    expect(await queuedUrls(userId)).toEqual([]);
  });
});

describe("findOrphanBlobs", () => {
  it("reports only old files that nothing refers to", async () => {
    const userId = await newUser();
    const inMessage = newUpload(userId);
    await seedChatWith(userId, inMessage);
    const viaFront = seedBlob(suffixed("front"));
    const chatId = await seedChat(userId);
    await seedMessage(chatId, [
      {
        type: "text",
        text: `https://gipiti.ru/_blob-read/${viaFront.slice(PUBLIC_BLOB_HOST.length + 1)}`,
      },
    ]);
    const orphan = seedBlob(suffixed("orphan"));
    // A file stored with a suffix: `list()` gives its `url` with it and its
    // `pathname` without, so only the `url` may be read.
    const generated = seedBlob(suffixed("generated"));
    await seedChatWith(userId, generated);
    const listPage = async () => ({
      blobs: [inMessage, viaFront, orphan, generated].map((url) => ({
        url,
        pathname: "generated.png",
        size: 7,
        uploadedAt: new Date(),
      })),
    });
    const input = { database: db, storeHost: STORE_HOST, listPage };

    const young = await findOrphanBlobs({ ...input, now: new Date() });
    const sixDays = await findOrphanBlobs({ ...input, now: later(24 * 6) });
    const old = await findOrphanBlobs({ ...input, now: later(24 * 8) });

    expect(young.orphans).toEqual([]);
    expect(sixDays.orphans).toEqual([]);
    expect(old.orphans.map(({ url }) => url)).toEqual([orphan]);
    expect(old.orphanBytes).toBe(7);
  });
});

describe("the reference query", () => {
  it("reads only the user's messages through the indexes", async () => {
    // Arrange: a few thousand messages of other users around the user's.
    const userId = await newUser();
    await seedChatWith(userId, newUpload(userId));
    const others = await Promise.all(Array.from({ length: 20 }, newUser));
    for (const otherId of others) {
      await db.execute(sql`
        WITH made AS (
          INSERT INTO "Chat" ("userId", "title", "createdAt")
          SELECT ${otherId}::uuid, 't', now() FROM generate_series(1, 20)
          RETURNING "id")
        INSERT INTO "Message_v2" ("chatId", "role", "parts", "attachments", "createdAt")
        SELECT made."id", 'user',
          json_build_array(json_build_object('type', 'text', 'text', repeat('x', 500))),
          '[]'::json, now()
        FROM made, generate_series(1, 15)`);
    }
    await db.execute(sql`ANALYZE "Chat", "Message_v2"`);

    // Act
    const plan = await db.execute<{ "QUERY PLAN": string }>(
      sql`EXPLAIN ${buildReferencedNeedlesQuery({ needles: ["u/a/b/"], userId })}`
    );
    const text = [...plan].map((row) => row["QUERY PLAN"]).join("\n");
    await db.delete(chat).where(inArray(chat.userId, others));

    // Assert
    expect(text).toContain("message_v2_chat_created_idx");
    expect(text).not.toContain('Seq Scan on "Message_v2"');
  });
});

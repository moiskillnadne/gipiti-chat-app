// The stored text of project files on a real Postgres. Only the Blob store's
// public URL is stubbed, on the global fetch.

import { eq, sql } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { db } from "@/server/db/connection";
import { projectFile, projectFileText, upload } from "@/server/db/schema";
import {
  deleteUsers,
  seedProject,
  seedUser,
} from "@/server/modules/projects/__integration__/seed-project-data";
import { attachUploadToProject } from "@/server/modules/projects/attach-upload-to-project";
import { loadProjectFilesContext } from "@/server/modules/projects/file-text/load-project-files-context";
import { extractProjectFileText } from "@/server/modules/projects/file-text/process-project-file";
import { readProjectFileContent } from "@/server/modules/projects/file-text/read-project-file-content";
import { listProjectFiles } from "@/server/modules/projects/list-project-files";
import {
  claimFileExtraction,
  getProjectFileEntries,
  saveFileText,
} from "@/server/modules/projects/queries/project-file-texts";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const BLOB_HOST = "https://teststore.public.blob.vercel-storage.com";

const createdUserIds: string[] = [];
let userId: string;
let projectId: string;
let downloads = 0;

const addFile = async (name: string, createdAt?: Date): Promise<string> => {
  const [row] = await db
    .insert(projectFile)
    .values({
      projectId,
      userId,
      name,
      size: 10,
      mimeType: "text/plain",
      blobUrl: `${BLOB_HOST}/${name}`,
      pathname: name,
      ...(createdAt ? { createdAt } : {}),
    })
    .returning({ id: projectFile.id });

  return row.id;
};

const readRows = async (fileId: string) =>
  await db
    .select()
    .from(projectFileText)
    .where(eq(projectFileText.fileId, fileId));

const sourceOf = (fileId: string, name: string) => ({
  id: fileId,
  mimeType: "text/plain",
  blobUrl: `${BLOB_HOST}/${name}`,
});

const age = async (fileId: string): Promise<void> => {
  await db.execute(
    sql`UPDATE "ProjectFileText" SET "extracted_at" = now() - interval '6 minutes' WHERE "file_id" = ${fileId}::uuid`
  );
};

beforeEach(async () => {
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_teststore_secret");
  vi.spyOn(console, "warn").mockReturnValue(undefined);
  downloads = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation((url) => {
    downloads += 1;
    const response = String(url).endsWith("missing.txt")
      ? new Response("no", { status: 404 })
      : new Response(`text of ${String(url).split("/").at(-1)}`);
    return Promise.resolve(response);
  });
  createdUserIds.length = 0;
  userId = await seedUser();
  createdUserIds.push(userId);
  projectId = await seedProject({ userId });
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await deleteUsers(createdUserIds);
});

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("extraction of a project file", () => {
  it("is done once when many calls start at once", async () => {
    // Arrange
    const fileId = await addFile("a.txt");

    // Act
    await Promise.all(
      Array.from({ length: 6 }, () =>
        extractProjectFileText(sourceOf(fileId, "a.txt"))
      )
    );
    await extractProjectFileText(sourceOf(fileId, "a.txt"));

    // Assert
    expect(downloads).toBe(1);
    expect(await readRows(fileId)).toMatchObject([
      { status: "ready", text: "text of a.txt", charCount: 13 },
    ]);
  });

  it("retries a failed file only once it is old, still as failed", async () => {
    // Arrange
    const fileId = await addFile("missing.txt");
    await extractProjectFileText(sourceOf(fileId, "missing.txt"));

    // Act
    const tooSoon = await claimFileExtraction({ fileId });
    await age(fileId);
    const later = await claimFileExtraction({ fileId });
    const again = await claimFileExtraction({ fileId });

    // Assert
    expect([tooSoon, later, again]).toEqual([false, true, false]);
    expect(await readRows(fileId)).toMatchObject([{ status: "failed" }]);
  });

  it("gives up a file whose process keeps dying, and no turn waits for it", async () => {
    // Arrange: a claim with nothing after it is what a killed process leaves.
    const fileId = await addFile("a.txt");
    const background: Promise<void>[] = [];
    const turn = () =>
      loadProjectFilesContext({
        projectId,
        userId,
        hasTools: true,
        runAfterResponse: (work) => background.push(work),
      });
    const readEntry = async () =>
      (await getProjectFileEntries({ projectId, userId }))[0];

    // Act and assert: three attempts, then it is over.
    const claims: boolean[] = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      claims.push(await claimFileExtraction({ fileId }));
      expect(await readEntry()).toMatchObject({
        status: "pending",
        isDue: false,
      });
      await age(fileId);
    }
    expect(claims).toEqual([true, true, true]);
    await expect(claimFileExtraction({ fileId })).resolves.toBe(false);
    expect(await readEntry()).toMatchObject({
      status: "failed",
      isDue: false,
      isInProgress: false,
    });
    await expect(turn()).resolves.toContain("could not be read");
    await expect(
      listProjectFiles({ userId, projectId })
    ).resolves.toMatchObject({ files: [{ textStatus: "failed" }] });
    await expect(
      readProjectFileContent({ projectId, userId, file: "1" })
    ).resolves.toHaveProperty("error", expect.stringContaining("failed"));
    expect(background).toEqual([]);
    expect(downloads).toBe(0);
  });

  it("waits only for the first attempt, and only while it can be alive", async () => {
    const fileId = await addFile("a.txt");
    const isWorthWaiting = async () =>
      (await getProjectFileEntries({ projectId, userId }))[0].isInProgress;
    await claimFileExtraction({ fileId });

    const atFirst = await isWorthWaiting();
    await db.execute(
      sql`UPDATE "ProjectFileText" SET "extracted_at" = now() - interval '41 seconds' WHERE "file_id" = ${fileId}::uuid`
    );
    const afterItsDeadline = await isWorthWaiting();
    await age(fileId);
    await claimFileExtraction({ fileId });
    const secondAttempt = await isWorthWaiting();

    expect([atFirst, afterItsDeadline, secondAttempt]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("never takes a finished file again", async () => {
    const fileId = await addFile("a.txt");
    await extractProjectFileText(sourceOf(fileId, "a.txt"));
    await age(fileId);

    await expect(claimFileExtraction({ fileId })).resolves.toBe(false);
  });

  it("goes with its file", async () => {
    const fileId = await addFile("a.txt");
    await extractProjectFileText(sourceOf(fileId, "a.txt"));

    await db.delete(projectFile).where(eq(projectFile.id, fileId));

    expect(await readRows(fileId)).toEqual([]);
  });

  it("does not fail for a file deleted meanwhile", async () => {
    const fileId = "00000000-0000-4000-8000-000000000000";

    await expect(
      extractProjectFileText(sourceOf(fileId, "a.txt"))
    ).resolves.toBeUndefined();
  });
});

describe("the files of a project", () => {
  it("are read at a turn, oldest first, and listed with their status", async () => {
    // Arrange
    await addFile("b.txt", new Date("2026-01-02T00:00:00Z"));
    await addFile("a.txt", new Date("2026-01-01T00:00:00Z"));
    const background: Promise<void>[] = [];

    // Act
    const block = await loadProjectFilesContext({
      projectId,
      userId,
      hasTools: true,
      runAfterResponse: (work) => background.push(work),
    });
    const listed = await listProjectFiles({ userId, projectId });

    // Assert
    expect(background).toHaveLength(1);
    expect(block).toContain('number="1" name="a.txt">\ntext of a.txt');
    expect(block).toContain('number="2" name="b.txt">\ntext of b.txt');
    expect(listed).toMatchObject({
      files: [
        { name: "b.txt", textStatus: "ready", charCount: 13 },
        { name: "a.txt", textStatus: "ready", charCount: 13 },
      ],
    });
    expect(JSON.stringify(listed)).not.toContain("text of");
  });

  it("are read by the tool only for their owner and project", async () => {
    const fileId = await addFile("a.txt");
    await claimFileExtraction({ fileId });
    await saveFileText({ fileId, status: "ready", text: "private" });
    const otherUserId = await seedUser();
    createdUserIds.push(otherUserId);
    const otherProjectId = await seedProject({ userId });

    const own = await readProjectFileContent({
      projectId,
      userId,
      file: "1",
    });
    const foreign = await readProjectFileContent({
      projectId,
      userId: otherUserId,
      file: "a.txt",
    });
    const elsewhere = await readProjectFileContent({
      projectId: otherProjectId,
      userId,
      file: "a.txt",
    });

    expect(own).toHaveProperty("content", "private");
    expect(foreign).toHaveProperty("error");
    expect(elsewhere).toHaveProperty("error");
    await expect(
      getProjectFileEntries({ projectId, userId: otherUserId })
    ).resolves.toEqual([]);
  });
});

describe("the file limit of a project", () => {
  const addUpload = async (): Promise<string> => {
    const [row] = await db
      .insert(upload)
      .values({
        userId,
        purpose: "project_file",
        status: "ready",
        pathname: `u/${userId}/${crypto.randomUUID()}/a.txt`,
        filename: "a.txt",
        declaredMediaType: "text/plain",
        declaredSizeBytes: 10,
        maxSizeBytes: 100,
        expiresAt: new Date(Date.now() + 60_000),
        url: `${BLOB_HOST}/a.txt`,
        sizeBytes: 10,
      })
      .returning({ id: upload.id });

    return row.id;
  };

  it("lets the 50th file in and refuses the 51st, also in a race", async () => {
    // Arrange
    for (let index = 0; index < 49; index += 1) {
      await addFile(`f${index}.txt`);
    }
    const uploadIds = await Promise.all(Array.from({ length: 4 }, addUpload));

    // Act
    const results = await Promise.all(
      uploadIds.map((uploadId) =>
        attachUploadToProject({ userId, projectId, uploadId })
      )
    );

    // Assert
    expect(results.map((result) => result.status).sort()).toEqual([
      "attached",
      "file_limit_reached",
      "file_limit_reached",
      "file_limit_reached",
    ]);
    expect(await getProjectFileEntries({ projectId, userId })).toHaveLength(50);
  });

  it("answers a replayed attach with what was read of the file", async () => {
    const uploadId = await addUpload();
    const first = await attachUploadToProject({ userId, projectId, uploadId });
    if (first.status !== "attached") {
      throw new Error(first.status);
    }
    await extractProjectFileText(sourceOf(first.file.id, "a.txt"));

    const again = await attachUploadToProject({ userId, projectId, uploadId });

    expect(again).toMatchObject({
      file: { id: first.file.id, textStatus: "ready", charCount: 13 },
    });
  });
});

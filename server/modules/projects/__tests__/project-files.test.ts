import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ProjectFile, Upload } from "@/server/db/schema";
import { deleteBlobByUrl } from "@/server/integrations/blob/store";
import { attachUploadToProject } from "@/server/modules/projects/attach-upload-to-project";
import { deleteProjectFileForUser } from "@/server/modules/projects/delete-project-file-for-user";
import { listProjectFiles } from "@/server/modules/projects/list-project-files";
import { getProjectOwnedByUser } from "@/server/modules/projects/queries/get-project-owned-by-user";
import { getProjectFilesWithTextStatus } from "@/server/modules/projects/queries/project-file-texts";
import {
  deleteProjectFileWithUpload,
  getProjectFileByUploadId,
  getProjectFileOfProject,
  insertProjectFileFromUpload,
  lockAndCountProjectFiles,
} from "@/server/modules/projects/queries/project-files-of-upload";
import { getUploadOfUser } from "@/server/modules/uploads/queries/get-upload-of-user";
import { markUploadAttached } from "@/server/modules/uploads/queries/update-upload-outcome";

vi.mock("server-only", () => ({}));

const transactionHandle = vi.hoisted(() => ({ name: "transaction" }));

vi.mock("@/server/db/connection", () => ({
  db: {
    transaction: vi.fn(async (work: (tx: unknown) => Promise<unknown>) =>
      work(transactionHandle)
    ),
  },
}));
vi.mock("@/server/integrations/blob/store", () => ({
  deleteBlobByUrl: vi.fn(),
}));
vi.mock("@/server/modules/projects/queries/project-file-texts", () => ({
  getProjectFilesWithTextStatus: vi.fn(),
}));
vi.mock("@/server/modules/projects/queries/get-project-owned-by-user", () => ({
  getProjectOwnedByUser: vi.fn(),
}));
vi.mock("@/server/modules/projects/queries/project-files-of-upload", () => ({
  deleteProjectFileWithUpload: vi.fn(),
  getProjectFileByUploadId: vi.fn(),
  getProjectFileOfProject: vi.fn(),
  insertProjectFileFromUpload: vi.fn(),
  lockAndCountProjectFiles: vi.fn(),
}));
vi.mock("@/server/modules/uploads/queries/get-upload-of-user", () => ({
  getUploadOfUser: vi.fn(),
}));
vi.mock("@/server/modules/uploads/queries/update-upload-outcome", () => ({
  markUploadAttached: vi.fn(),
}));

const USER_ID = "user-1";
const PROJECT_ID = "project-1";
const UPLOAD_ID = "upload-1";
const FILE_ID = "file-1";
const BLOB_URL = "https://teststore.public.blob.vercel-storage.com/u/a/b/c.pdf";

const makeUpload = (overrides: Partial<Upload> = {}): Upload =>
  ({
    id: UPLOAD_ID,
    userId: USER_ID,
    purpose: "project_file",
    status: "ready",
    pathname: "u/a/b/c.pdf",
    filename: "c.pdf",
    declaredMediaType: "application/pdf",
    maxSizeBytes: 25,
    url: BLOB_URL,
    name: "c.pdf",
    mediaType: "application/pdf",
    sizeBytes: 900,
    rejectionReason: null,
    attachedAt: null,
    ...overrides,
  }) as Upload;

const makeFile = (overrides: Partial<ProjectFile> = {}): ProjectFile =>
  ({
    id: FILE_ID,
    projectId: PROJECT_ID,
    userId: USER_ID,
    uploadId: UPLOAD_ID,
    blobUrl: BLOB_URL,
    ...overrides,
  }) as ProjectFile;

const attach = () =>
  attachUploadToProject({
    userId: USER_ID,
    projectId: PROJECT_ID,
    uploadId: UPLOAD_ID,
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.mocked(getProjectOwnedByUser).mockResolvedValue({
    id: PROJECT_ID,
  } as never);
  vi.mocked(getUploadOfUser).mockResolvedValue(makeUpload());
  vi.mocked(getProjectFileByUploadId).mockResolvedValue(null);
  vi.mocked(lockAndCountProjectFiles).mockResolvedValue(0);
  vi.mocked(insertProjectFileFromUpload).mockResolvedValue(makeFile());
});

describe("listProjectFiles", () => {
  it("lists the files of a project of the user", async () => {
    // Arrange
    const listed = { ...makeFile(), textStatus: null, charCount: null };
    vi.mocked(getProjectFilesWithTextStatus).mockResolvedValue([listed]);

    // Act
    const result = await listProjectFiles({
      userId: USER_ID,
      projectId: PROJECT_ID,
    });

    // Assert
    expect(result).toEqual({ status: "ok", files: [listed] });
  });

  it("is not found for a project of another user, and reads no files", async () => {
    // Arrange
    vi.mocked(getProjectOwnedByUser).mockResolvedValue(null);

    // Act
    const result = await listProjectFiles({
      userId: USER_ID,
      projectId: PROJECT_ID,
    });

    // Assert
    expect(result).toEqual({ status: "project_not_found" });
    expect(getProjectFilesWithTextStatus).not.toHaveBeenCalled();
  });
});

describe("attachUploadToProject", () => {
  it("refuses a file beyond the limit of the project", async () => {
    // Arrange
    vi.mocked(lockAndCountProjectFiles).mockResolvedValue(50);

    // Act
    const result = await attach();

    // Assert
    expect(result).toEqual({ status: "file_limit_reached", limit: 50 });
    expect(insertProjectFileFromUpload).not.toHaveBeenCalled();
    expect(markUploadAttached).not.toHaveBeenCalled();
  });

  it("makes a file from a ready upload, copying what complete stored", async () => {
    // Act
    const result = await attach();

    // Assert
    expect(result).toEqual({ status: "attached", file: makeFile() });
    expect(insertProjectFileFromUpload).toHaveBeenCalledWith(
      {
        projectId: PROJECT_ID,
        userId: USER_ID,
        uploadId: UPLOAD_ID,
        name: "c.pdf",
        size: 900,
        mimeType: "application/pdf",
        blobUrl: BLOB_URL,
        pathname: "u/a/b/c.pdf",
      },
      transactionHandle
    );
  });

  it("marks the upload as attached in the same transaction as the file", async () => {
    // Act
    await attach();

    // Assert
    expect(markUploadAttached).toHaveBeenCalledWith(
      { uploadId: UPLOAD_ID },
      transactionHandle
    );
  });

  it("is not found when the project is deleted while the file is inserted", async () => {
    // Arrange: Drizzle puts the SQLSTATE on `.cause`.
    const driverError = Object.assign(new Error("violates foreign key"), {
      code: "23503",
    });
    vi.mocked(insertProjectFileFromUpload).mockRejectedValue(
      new Error("Failed query", { cause: driverError })
    );

    // Act
    const result = await attach();

    // Assert
    expect(result).toEqual({ status: "project_not_found" });
  });

  it("does not hide another database error", async () => {
    // Arrange
    vi.mocked(insertProjectFileFromUpload).mockRejectedValue(
      new Error("connection lost")
    );

    // Act
    const attaching = attach();

    // Assert
    await expect(attaching).rejects.toThrow("connection lost");
  });

  it("refuses an upload that was attached once and whose file is gone", async () => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(
      makeUpload({ attachedAt: new Date("2026-03-04T05:06:07.000Z") })
    );
    vi.mocked(getProjectFileByUploadId).mockResolvedValue(null);

    // Act
    const result = await attach();

    // Assert
    expect(result).toEqual({ status: "upload_unavailable" });
    expect(insertProjectFileFromUpload).not.toHaveBeenCalled();
    expect(markUploadAttached).not.toHaveBeenCalled();
  });

  it("still returns the file of a replay although the upload is marked attached", async () => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(
      makeUpload({ attachedAt: new Date("2026-03-04T05:06:07.000Z") })
    );
    vi.mocked(getProjectFileByUploadId).mockResolvedValue(makeFile());

    // Act
    const result = await attach();

    // Assert
    expect(result).toEqual({ status: "attached", file: makeFile() });
    expect(markUploadAttached).not.toHaveBeenCalled();
  });

  it("locks the upload while it works", async () => {
    // Act
    await attach();

    // Assert
    expect(getUploadOfUser).toHaveBeenCalledWith(
      { uploadId: UPLOAD_ID, userId: USER_ID, shouldLock: true },
      transactionHandle
    );
  });

  it("returns the same file for a replay into the same project", async () => {
    // Arrange
    vi.mocked(getProjectFileByUploadId).mockResolvedValue(makeFile());

    // Act
    const result = await attach();

    // Assert
    expect(result).toEqual({ status: "attached", file: makeFile() });
    expect(insertProjectFileFromUpload).not.toHaveBeenCalled();
  });

  it("refuses an upload that is already a file of another project", async () => {
    // Arrange
    vi.mocked(getProjectFileByUploadId).mockResolvedValue(
      makeFile({ projectId: "project-2" })
    );

    // Act
    const result = await attach();

    // Assert
    expect(result).toEqual({ status: "upload_unavailable" });
    expect(insertProjectFileFromUpload).not.toHaveBeenCalled();
  });

  it("is not found for another user's project, before it looks at the upload", async () => {
    // Arrange
    vi.mocked(getProjectOwnedByUser).mockResolvedValue(null);

    // Act
    const result = await attach();

    // Assert
    expect(result).toEqual({ status: "project_not_found" });
    expect(getUploadOfUser).not.toHaveBeenCalled();
  });

  it.each([
    ["unknown or another user's", null],
    ["made for a chat", makeUpload({ purpose: "chat_attachment" })],
    ["still pending", makeUpload({ status: "pending", url: null })],
  ])("refuses an upload that is %s", async (_scenario, uploadRow) => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(uploadRow);

    // Act
    const result = await attach();

    // Assert
    expect(result).toEqual({ status: "upload_unavailable" });
    expect(insertProjectFileFromUpload).not.toHaveBeenCalled();
  });

  it("repeats the refusal of a rejected upload", async () => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(
      makeUpload({ status: "rejected", rejectionReason: "file_too_large" })
    );

    // Act
    const result = await attach();

    // Assert
    expect(result).toEqual({
      status: "upload_rejected",
      reason: "file_too_large",
      maxSizeBytes: 25,
    });
  });
});

describe("deleteProjectFileForUser", () => {
  const remove = () =>
    deleteProjectFileForUser({
      userId: USER_ID,
      projectId: PROJECT_ID,
      fileId: FILE_ID,
    });

  it("deletes the row and its upload, then the blob", async () => {
    // Arrange
    vi.mocked(getProjectFileOfProject).mockResolvedValue(makeFile());

    // Act
    const result = await remove();

    // Assert
    expect(result).toEqual({ status: "deleted" });
    expect(deleteProjectFileWithUpload).toHaveBeenCalledWith(
      makeFile(),
      transactionHandle
    );
    expect(deleteBlobByUrl).toHaveBeenCalledWith(BLOB_URL);
  });

  it("is not found for a file of another user or project, and deletes nothing", async () => {
    // Arrange
    vi.mocked(getProjectFileOfProject).mockResolvedValue(null);

    // Act
    const result = await remove();

    // Assert
    expect(result).toEqual({ status: "file_not_found" });
    expect(deleteProjectFileWithUpload).not.toHaveBeenCalled();
    expect(deleteBlobByUrl).not.toHaveBeenCalled();
  });

  it("still deletes the file when the blob cannot be deleted, as the legacy route does", async () => {
    // Arrange
    vi.mocked(getProjectFileOfProject).mockResolvedValue(makeFile());
    vi.mocked(deleteBlobByUrl).mockRejectedValue(new Error("store down"));

    // Act
    const result = await remove();

    // Assert
    expect(result).toEqual({ status: "deleted" });
    expect(console.error).toHaveBeenCalled();
  });
});

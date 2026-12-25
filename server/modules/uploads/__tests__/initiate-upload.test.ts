import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkUploadStartRateLimit } from "@/server/http/rate-limit";
import { getUploadFrontUrl } from "@/server/integrations/blob/blob-config";
import { signClientUpload } from "@/server/integrations/blob/client-upload";
import { initiateUpload } from "@/server/modules/uploads/initiate-upload";
import { countPendingUploadsOfUser } from "@/server/modules/uploads/queries/count-pending-uploads";
import { insertUpload } from "@/server/modules/uploads/queries/insert-upload";
import {
  MAX_PENDING_UPLOADS_PER_USER,
  UPLOAD_COMPLETION_WINDOW_MS,
  UPLOAD_TOKEN_LIFETIME_MS,
} from "@/server/modules/uploads/upload-windows";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/http/rate-limit", () => ({
  checkUploadStartRateLimit: vi.fn(),
  getRateLimitResetSeconds: vi.fn(() => 42),
}));
vi.mock("@/server/integrations/blob/blob-config", () => ({
  getUploadFrontUrl: vi.fn(),
}));
vi.mock("@/server/integrations/blob/client-upload", () => ({
  signClientUpload: vi.fn(),
}));
vi.mock("@/server/modules/uploads/queries/count-pending-uploads", () => ({
  countPendingUploadsOfUser: vi.fn(),
}));
vi.mock("@/server/modules/uploads/queries/insert-upload", () => ({
  insertUpload: vi.fn(),
}));

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const PDF_PATHNAME_PATTERN = /\/scan\.pdf$/;
const NOW = new Date("2026-03-04T05:06:07.000Z");
const REQUEST = {
  method: "PUT" as const,
  url: "https://blob.example.test/x",
  headers: { authorization: "Bearer token" },
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.clearAllMocks();
  vi.mocked(checkUploadStartRateLimit).mockResolvedValue({ success: true });
  vi.mocked(signClientUpload).mockResolvedValue(REQUEST);
  vi.mocked(countPendingUploadsOfUser).mockResolvedValue(0);
  vi.mocked(getUploadFrontUrl).mockReturnValue(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("initiateUpload", () => {
  it("records a pending row and signs a request valid for 15 minutes", async () => {
    // Act
    const result = await initiateUpload({
      userId: USER_ID,
      purpose: "chat_attachment",
      filename: "Отчёт.pdf",
      sizeBytes: 1000,
      mediaType: "application/pdf",
      isBehindUploadFront: false,
    });

    // Assert
    const expiresAt = new Date(NOW.getTime() + UPLOAD_TOKEN_LIFETIME_MS);
    expect(UPLOAD_TOKEN_LIFETIME_MS).toBe(15 * 60 * 1000);
    expect(result).toEqual({
      status: "started",
      uploadId: expect.any(String),
      mediaType: "application/pdf",
      maxSizeBytes: 10 * 1024 * 1024,
      expiresAt,
      request: REQUEST,
    });
    const signed = vi.mocked(signClientUpload).mock.calls[0][0];
    const inserted = vi.mocked(insertUpload).mock.calls[0][0];
    expect(signed).toEqual({
      pathname: `u/${USER_ID}/${inserted.id}/file.pdf`,
      mediaType: "application/pdf",
      maxSizeBytes: 10 * 1024 * 1024,
      validUntil: expiresAt,
    });
    expect(inserted).toEqual({
      id: expect.any(String),
      userId: USER_ID,
      purpose: "chat_attachment",
      pathname: signed.pathname,
      filename: "Отчёт.pdf",
      declaredMediaType: "application/pdf",
      declaredSizeBytes: 1000,
      maxSizeBytes: 10 * 1024 * 1024,
      expiresAt,
    });
  });

  it("signs the type it resolved from the extension for a text file", async () => {
    // Act
    const result = await initiateUpload({
      userId: USER_ID,
      purpose: "chat_attachment",
      filename: "data.csv",
      sizeBytes: 10,
      mediaType: "application/vnd.ms-excel",
      isBehindUploadFront: false,
    });

    // Assert
    expect(result).toMatchObject({ status: "started", mediaType: "text/csv" });
  });

  it("refuses a file over the cap with the cap, and records nothing", async () => {
    // Act
    const result = await initiateUpload({
      userId: USER_ID,
      purpose: "chat_attachment",
      filename: "big.pdf",
      sizeBytes: 10 * 1024 * 1024 + 1,
      mediaType: "application/pdf",
      isBehindUploadFront: false,
    });

    // Assert
    expect(result).toEqual({
      status: "file_too_large",
      maxSizeBytes: 10 * 1024 * 1024,
    });
    expect(insertUpload).not.toHaveBeenCalled();
    expect(signClientUpload).not.toHaveBeenCalled();
  });

  it("accepts the same size as a project file, whose cap is 25 MB", async () => {
    // Act
    const result = await initiateUpload({
      userId: USER_ID,
      purpose: "project_file",
      filename: "big.pdf",
      sizeBytes: 24 * 1024 * 1024,
      mediaType: "application/pdf",
      isBehindUploadFront: false,
    });

    // Assert
    expect(result).toMatchObject({
      status: "started",
      maxSizeBytes: 25 * 1024 * 1024,
    });
  });

  it("checks the size before the type, as the legacy routes do", async () => {
    // Act
    const result = await initiateUpload({
      userId: USER_ID,
      purpose: "chat_attachment",
      filename: "big.zip",
      sizeBytes: 11 * 1024 * 1024,
      isBehindUploadFront: false,
    });

    // Assert
    expect(result.status).toBe("file_too_large");
  });

  it("refuses a type the purpose does not accept, and records nothing", async () => {
    // Act
    const result = await initiateUpload({
      userId: USER_ID,
      purpose: "project_file",
      filename: "photo.png",
      sizeBytes: 10,
      mediaType: "image/png",
      isBehindUploadFront: false,
    });

    // Assert
    expect(result).toEqual({ status: "unsupported_type" });
    expect(insertUpload).not.toHaveBeenCalled();
  });

  it("logs one line with safe fields only for a refused type", async () => {
    // Arrange
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(vi.fn());

    // Act
    await initiateUpload({
      userId: USER_ID,
      purpose: "chat_attachment",
      filename: "Паспорт Иванова.GIF",
      sizeBytes: 10,
      mediaType: "image/gif",
      isBehindUploadFront: false,
    });

    // Assert
    expect(warnSpy.mock.calls).toEqual([
      [
        "[uploads] type refused",
        {
          purpose: "chat_attachment",
          declaredMediaType: "image/gif",
          extension: ".gif",
          sizeBytes: 10,
        },
      ],
    ]);
    warnSpy.mockRestore();
  });

  it("logs nothing for an accepted file", async () => {
    // Arrange
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(vi.fn());

    // Act
    await initiateUpload({
      userId: USER_ID,
      purpose: "chat_attachment",
      filename: "a.pdf",
      sizeBytes: 10,
      mediaType: "application/pdf",
      isBehindUploadFront: false,
    });

    // Assert
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("refuses when the limiter says the user started too many uploads", async () => {
    // Arrange
    vi.mocked(checkUploadStartRateLimit).mockResolvedValue({
      success: false,
      reset: 1,
    });

    // Act
    const result = await initiateUpload({
      userId: USER_ID,
      purpose: "chat_attachment",
      filename: "a.pdf",
      sizeBytes: 10,
      mediaType: "application/pdf",
      isBehindUploadFront: false,
    });

    // Assert
    expect(result).toEqual({ status: "rate_limited", retryAfterSeconds: 42 });
    expect(checkUploadStartRateLimit).toHaveBeenCalledWith(USER_ID);
    expect(insertUpload).not.toHaveBeenCalled();
  });

  it("refuses an empty file before anything else", async () => {
    // Act
    const result = await initiateUpload({
      userId: USER_ID,
      purpose: "chat_attachment",
      filename: "empty.pdf",
      sizeBytes: 0,
      mediaType: "application/pdf",
      isBehindUploadFront: false,
    });

    // Assert
    expect(result).toEqual({ status: "empty_file" });
    expect(insertUpload).not.toHaveBeenCalled();
  });

  it("treats application/octet-stream as no type, so the extension decides", async () => {
    // Act
    const result = await initiateUpload({
      userId: USER_ID,
      purpose: "chat_attachment",
      filename: "scan.pdf",
      sizeBytes: 10,
      mediaType: "application/octet-stream",
      isBehindUploadFront: false,
    });

    // Assert
    expect(result).toMatchObject({
      status: "started",
      mediaType: "application/pdf",
    });
  });

  it("gives a name without an extension the extension of its type", async () => {
    // Act
    await initiateUpload({
      userId: USER_ID,
      purpose: "chat_attachment",
      filename: "scan",
      sizeBytes: 10,
      mediaType: "application/pdf",
      isBehindUploadFront: false,
    });

    // Assert
    expect(vi.mocked(signClientUpload).mock.calls[0][0].pathname).toMatch(
      PDF_PATHNAME_PATTERN
    );
  });

  it("refuses with a plain 429 when the user has the most pending uploads, and records nothing", async () => {
    // Arrange
    vi.mocked(countPendingUploadsOfUser).mockResolvedValue(
      MAX_PENDING_UPLOADS_PER_USER
    );

    // Act
    const result = await initiateUpload({
      userId: USER_ID,
      purpose: "chat_attachment",
      filename: "a.pdf",
      sizeBytes: 10,
      mediaType: "application/pdf",
      isBehindUploadFront: false,
    });

    // Assert
    expect(result).toEqual({ status: "too_many_pending" });
    expect(insertUpload).not.toHaveBeenCalled();
    expect(signClientUpload).not.toHaveBeenCalled();
  });

  it("counts only the uploads that can still be completed, and allows one below the cap", async () => {
    // Arrange
    vi.mocked(countPendingUploadsOfUser).mockResolvedValue(
      MAX_PENDING_UPLOADS_PER_USER - 1
    );

    // Act
    const result = await initiateUpload({
      userId: USER_ID,
      purpose: "chat_attachment",
      filename: "a.pdf",
      sizeBytes: 10,
      mediaType: "application/pdf",
      isBehindUploadFront: false,
    });

    // Assert
    expect(result.status).toBe("started");
    expect(countPendingUploadsOfUser).toHaveBeenCalledWith({
      userId: USER_ID,
      since: new Date(NOW.getTime() - UPLOAD_COMPLETION_WINDOW_MS),
    });
  });

  describe("the upload front", () => {
    const FRONT_URL = "https://front.example.test/_blob-upload";
    const startWith = (isBehindUploadFront: boolean) =>
      initiateUpload({
        userId: USER_ID,
        purpose: "chat_attachment",
        filename: "file.pdf",
        sizeBytes: 1000,
        mediaType: "application/pdf",
        isBehindUploadFront,
      });

    it("signs for the front when behind it and the variable is set", async () => {
      // Arrange
      vi.mocked(getUploadFrontUrl).mockReturnValue(FRONT_URL);

      // Act
      await startWith(true);

      // Assert
      expect(vi.mocked(signClientUpload).mock.calls[0][0].baseUrl).toBe(
        FRONT_URL
      );
    });

    it("signs for the store when behind the front but the variable is unset", async () => {
      // Act
      await startWith(true);

      // Assert
      expect(
        vi.mocked(signClientUpload).mock.calls[0][0].baseUrl
      ).toBeUndefined();
    });

    it("signs for the store and does not read the variable when not behind the front", async () => {
      // Arrange
      vi.mocked(getUploadFrontUrl).mockReturnValue(FRONT_URL);

      // Act
      await startWith(false);

      // Assert
      expect(
        vi.mocked(signClientUpload).mock.calls[0][0].baseUrl
      ).toBeUndefined();
      expect(getUploadFrontUrl).not.toHaveBeenCalled();
    });
  });
});

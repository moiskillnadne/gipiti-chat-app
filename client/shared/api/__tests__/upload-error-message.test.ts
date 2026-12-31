import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";

import { getProjectLimitMessage } from "@/client/shared/api/project-error-message";
import { getUploadErrorMessage } from "@/client/shared/api/upload-error-message";
import errors from "@/messages/ru.errors.json" with { type: "json" };

const FILE_NAME = "report.pdf";

const describeUpload = (error: unknown, purpose = "chat_attachment" as const) =>
  getUploadErrorMessage(error, { purpose, fileName: FILE_NAME });

describe("getUploadErrorMessage", () => {
  it("names the file for an empty one", () => {
    // Arrange
    const error = new ORPCError("BAD_REQUEST", {
      data: { reason: "empty_file" },
    });

    // Act
    const message = describeUpload(error);

    // Assert
    expect(message).toEqual({
      key: "api.uploadEmptyFile",
      values: { name: FILE_NAME },
    });
  });

  it("shows the limit of a too large file in megabytes", () => {
    // Arrange
    const error = new ORPCError("PAYLOAD_TOO_LARGE", {
      data: { reason: "file_too_large", maxSizeBytes: 10 * 1024 * 1024 },
    });

    // Act
    const message = describeUpload(error);

    // Assert
    expect(message?.key).toBe("api.uploadTooLarge");
    expect(message?.values.limit).toContain("10");
  });

  const unsupportedType = new ORPCError("UNSUPPORTED_MEDIA_TYPE", {
    data: { reason: "unsupported_type" },
  });

  it("names the refused file in the chat's type list", () => {
    // Act
    const message = describeUpload(unsupportedType);

    // Assert
    expect(message).toEqual({
      key: "api.uploadUnsupportedChatType",
      values: { name: FILE_NAME },
    });
  });

  it.each([
    ["photo.heic", "UNSUPPORTED_MEDIA_TYPE"],
    ["a name without an extension", "UNSUPPORTED_MEDIA_TYPE"],
    ["photo.webp", "UNSUPPORTED_MEDIA_TYPE"],
    ["photo.heic", "PAYLOAD_TOO_LARGE"],
  ])(
    "says the browser could not open the unconverted %s refused with %s",
    (fileName, code) => {
      // Arrange
      const error = new ORPCError(code, {
        data: { maxSizeBytes: 10 * 1024 * 1024 },
      });

      // Act
      const message = getUploadErrorMessage(error, {
        purpose: "chat_attachment",
        fileName,
        isUnconvertedImage: true,
      });

      // Assert
      expect(message).toEqual({
        key: "api.uploadUnreadableImage",
        values: { name: fileName },
      });
    }
  );

  it("keeps the size text for a converted picture that is still too large", () => {
    // Act
    const message = getUploadErrorMessage(
      new ORPCError("PAYLOAD_TOO_LARGE", {
        data: { maxSizeBytes: 10 * 1024 * 1024 },
      }),
      {
        purpose: "chat_attachment",
        fileName: "photo.heic",
        isUnconvertedImage: false,
      }
    );

    // Assert
    expect(message?.key).toBe("api.uploadTooLarge");
  });

  it("keeps the project's type list, even for a HEIC file", () => {
    // Act
    const message = getUploadErrorMessage(unsupportedType, {
      purpose: "project_file",
      fileName: "photo.heic",
      isUnconvertedImage: true,
    });

    // Assert
    expect(message).toEqual({
      key: "api.uploadUnsupportedProjectType",
      values: {},
    });
  });

  it("has its own text for too many unfinished uploads", () => {
    // Arrange
    const error = new ORPCError("TOO_MANY_REQUESTS", {
      data: { reason: "too_many_pending" },
    });

    // Act
    const message = describeUpload(error);

    // Assert
    expect(message?.key).toBe("api.uploadTooManyPending");
  });

  it("uses the generic too-many-requests text for the rate limit", () => {
    // Arrange
    const error = new ORPCError("TOO_MANY_REQUESTS", {
      data: { reason: "rate_limited" },
    });

    // Act
    const message = describeUpload(error);

    // Assert
    expect(message?.key).toBe("api.TOO_MANY_REQUESTS");
  });

  it("says the store is unavailable for an upstream failure", () => {
    // Arrange
    const error = new ORPCError("UPSTREAM_ERROR", { status: 502 });

    // Act
    const message = describeUpload(error);

    // Assert
    expect(message?.key).toBe("api.uploadStoreUnavailable");
  });

  it("reports a missing upload as a failed upload", () => {
    // Arrange
    const error = new ORPCError("CONFLICT", {
      data: { reason: "upload_not_found" },
    });

    // Act
    const message = describeUpload(error);

    // Assert
    expect(message?.key).toBe("api.uploadFailed");
  });

  it("reports an expired upload (404 from complete) as a failed upload", () => {
    // Act
    const message = describeUpload(new ORPCError("NOT_FOUND"));

    // Assert
    expect(message?.key).toBe("api.uploadFailed");
  });

  it("keeps the generic not-found text for the attach call, where the project is gone", () => {
    // Act
    const message = getUploadErrorMessage(new ORPCError("NOT_FOUND"), {
      purpose: "project_file",
      fileName: FILE_NAME,
      stage: "attach",
    });

    // Assert
    expect(message?.key).toBe("api.NOT_FOUND");
  });

  it("falls back to the failed-upload text for an unknown failure", () => {
    // Act
    const message = describeUpload(new Error("boom"));

    // Assert
    expect(message?.key).toBe("api.uploadFailed");
  });

  it("keeps the generic texts for failures that are not about the file", () => {
    // Act
    const unauthorized = describeUpload(new ORPCError("UNAUTHORIZED"));
    const offline = describeUpload(new TypeError("Failed to fetch"));

    // Assert
    expect(unauthorized?.key).toBe("api.UNAUTHORIZED");
    expect(offline?.key).toBe("api.network");
  });

  it("reports a picture that could not be read as a failed upload", () => {
    // Act
    const message = describeUpload(
      new DOMException("gone", "NotReadableError")
    );

    // Assert
    expect(message?.key).toBe("api.uploadFailed");
  });

  it("returns nothing for a cancelled call", () => {
    // Act
    const message = describeUpload(new DOMException("aborted", "AbortError"));

    // Assert
    expect(message).toBeNull();
  });

  it("only returns keys that exist in ru.errors.json", () => {
    // Arrange
    const keys = [
      "api.uploadFailed",
      "api.uploadEmptyFile",
      "api.uploadTooLarge",
      "api.uploadUnsupportedChatType",
      "api.uploadUnreadableImage",
      "api.uploadUnsupportedProjectType",
      "api.uploadTooManyPending",
      "api.uploadStoreUnavailable",
      "api.projectLimitReached",
    ];

    // Act and Assert
    for (const key of keys) {
      expect(Object.keys(errors.api)).toContain(key.replace("api.", ""));
    }
  });
});

describe("getProjectLimitMessage", () => {
  it("carries the limit of a 409 project_limit_reached", () => {
    // Arrange
    const error = new ORPCError("CONFLICT", {
      data: { reason: "project_limit_reached", limit: 100 },
    });

    // Act
    const message = getProjectLimitMessage(error);

    // Assert
    expect(message).toEqual({
      key: "api.projectLimitReached",
      values: { limit: "100" },
    });
  });

  it.each([
    ["another conflict", new ORPCError("CONFLICT", { data: { reason: "x" } })],
    ["another code", new ORPCError("FORBIDDEN")],
    ["a plain error", new Error("boom")],
  ])("returns null for %s", (_label, error) => {
    // Act
    const message = getProjectLimitMessage(error);

    // Assert
    expect(message).toBeNull();
  });
});

describe("getUploadErrorMessage for old PowerPoint formats", () => {
  it.each(["deck.ppt", "deck.PPTM", "show.ppsm"])(
    "asks for .pptx instead of %s",
    (fileName) => {
      const message = getUploadErrorMessage(
        new ORPCError("UNSUPPORTED_MEDIA_TYPE", {
          data: { reason: "unsupported_type" },
        }),
        { purpose: "chat_attachment", fileName }
      );

      expect(message).toEqual({
        key: "api.uploadUnreadPresentation",
        values: { name: fileName },
      });
      expect(errors.api.uploadUnreadPresentation).toContain(".pptx");
    }
  );
});

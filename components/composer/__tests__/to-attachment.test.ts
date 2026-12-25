import { describe, expect, it } from "vitest";

import type { UploadResult } from "@/client/shared/api/upload-file";
import { toAttachment } from "@/components/composer/to-attachment";
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_NAME_LENGTH,
} from "@/lib/attachments/attachment-limits";

const MEGABYTE = 1024 * 1024;
const URL = "https://store.example.test/u/user/upload/IMG_1.jpg";

const makeFile = (name: string, sizeBytes: number, type: string): File =>
  new File([new Uint8Array(sizeBytes)], name, { type });

const readyResult = (isTruncated = false): UploadResult => ({
  status: "ready",
  file: {
    uploadId: "6f1b6a0e-0c4e-4d4e-9b8a-0a5f6f4a9c11",
    url: URL,
    name: "IMG_1.jpg",
    mediaType: "image/jpeg",
    sizeBytes: 4 * MEGABYTE,
    isTruncated,
  },
});

const picked = makeFile("IMG_1.heic", 12 * MEGABYTE, "image/heic");
const sent = makeFile("IMG_1.jpg", 4 * MEGABYTE, "image/jpeg");

describe("toAttachment", () => {
  it("takes the name and the size from the sent file, not the picked one", () => {
    // Act
    const settled = toAttachment({
      pickedFile: picked,
      sentFile: sent,
      result: readyResult(),
    });

    // Assert
    expect(settled).toEqual({
      attachment: {
        url: URL,
        name: "IMG_1.jpg",
        contentType: "image/jpeg",
        size: 4 * MEGABYTE,
      },
      truncatedName: null,
    });
    expect(settled?.attachment.size).toBeLessThanOrEqual(MAX_ATTACHMENT_BYTES);
  });

  it("cuts a name that is too long", () => {
    // Arrange
    const longName = `${"a".repeat(MAX_ATTACHMENT_NAME_LENGTH)}.jpg`;

    // Act
    const settled = toAttachment({
      pickedFile: picked,
      sentFile: makeFile(longName, 1, "image/jpeg"),
      result: readyResult(),
    });

    // Assert
    expect(settled?.attachment.name).toHaveLength(MAX_ATTACHMENT_NAME_LENGTH);
  });

  it("warns about a cut text under the picked name", () => {
    // Act
    const settled = toAttachment({
      pickedFile: picked,
      sentFile: sent,
      result: readyResult(true),
    });

    // Assert
    expect(settled?.truncatedName).toBe("IMG_1.heic");
  });

  it.each<UploadResult>([
    { status: "aborted" },
    { status: "failed", error: new Error("boom"), put: null },
  ])("gives nothing for a $status upload", (result) => {
    // Act
    const settled = toAttachment({
      pickedFile: picked,
      sentFile: sent,
      result,
    });

    // Assert
    expect(settled).toBeNull();
  });
});

import { describe, expect, it } from "vitest";

import { describeRefusedFile } from "@/server/modules/uploads/describe-refused-file";

const describeFile = (filename: string, declaredMediaType?: string) =>
  describeRefusedFile({
    purpose: "chat_attachment",
    filename,
    declaredMediaType,
    sizeBytes: 5,
  });

describe("describeRefusedFile", () => {
  it("keeps the purpose, the size, the bare media type and the extension", () => {
    // Act
    const description = describeFile("IMG_1.HEIC", "Image/HEIC; codecs=hevc");

    // Assert
    expect(description).toEqual({
      purpose: "chat_attachment",
      declaredMediaType: "image/heic",
      extension: ".heic",
      sizeBytes: 5,
    });
  });

  it.each([
    ["Договор. Иванов", "other"],
    ["file", "none"],
    ["file.", "other"],
    ["archive.abcdefghijk", "other"],
  ])("logs the extension of %s as %s", (filename, extension) => {
    // Act
    const description = describeFile(filename);

    // Assert
    expect(description.extension).toBe(extension);
  });

  it.each([
    ["absent", undefined, "none"],
    ["blank", "   ", "none"],
    ["not type/subtype", "Паспорт Иванова", "invalid"],
    ["two slashes", "a/b/c", "invalid"],
    ["only parameters", ";x=1", "invalid"],
    ["too long", `image/${"a".repeat(100)}`, "invalid"],
  ])("logs a media type that is %s safely", (_label, mediaType, expected) => {
    // Act
    const description = describeFile("a.bin", mediaType);

    // Assert
    expect(description.declaredMediaType).toBe(expected);
  });
});

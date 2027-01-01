import { describe, expect, it, vi } from "vitest";

import { postRequestBodySchema } from "@/app/(chat)/api/chat/schema";
import {
  CHAT_ATTACHMENT_MEDIA_TYPES,
  toConfigDto,
} from "@/server/api/v1/_mappers/config";
import { configSchema } from "@/server/api/v1/_schemas/config";
import { resolveUploadMediaType } from "@/server/modules/uploads/upload-policy";

vi.mock("server-only", () => ({}));

const TEXT_MEDIA_TYPE = /^text\//;

const NO_RELEASE = {
  minSupportedVersion: null,
  latestVersion: null,
  updateUrl: null,
};

const input = {
  isSignupEnabled: true,
  isReferralProgramOn: false,
  minorUnits: 2,
  clients: { ios: NO_RELEASE, android: NO_RELEASE },
  signInServices: ["yandex"],
  readFront: null,
  appOrigin: "https://example.test",
};

describe("toConfigDto", () => {
  it("gives a valid config with the legal addresses", () => {
    const config = toConfigDto(input);

    expect(() => configSchema.parse(config)).not.toThrow();
    expect(config.media.readFront).toBeNull();
    expect(config.legal).toEqual({
      offerUrl: "https://example.test/legal/offer",
      privacyUrl: "https://example.test/legal/privacy",
    });
  });

  it("names the store address the read front replaces", () => {
    const config = toConfigDto({
      ...input,
      readFront: {
        storeHost: "store.public.blob.example.test",
        frontUrl: "https://example.test/_blob-read",
      },
    });

    expect(config.media.readFront).toEqual({
      storeBaseUrl: "https://store.public.blob.example.test",
      frontBaseUrl: "https://example.test/_blob-read",
    });
  });

  it("lists the media types the turn's file part accepts, all of them", () => {
    const filePart =
      postRequestBodySchema.shape.message.shape.parts.element.options[1];

    expect([...CHAT_ATTACHMENT_MEDIA_TYPES].sort()).toEqual(
      [...filePart.shape.mediaType.options].sort()
    );
  });

  it("lists extensions the upload takes as text whatever the device says", () => {
    const { textExtensions } = toConfigDto(input).attachments;

    expect(textExtensions).toContain(".md");
    for (const extension of textExtensions) {
      const mediaType = resolveUploadMediaType({
        purpose: "chat_attachment",
        filename: `file${extension}`,
        declaredMediaType: "video/mp2t",
      });

      expect(CHAT_ATTACHMENT_MEDIA_TYPES, extension).toContain(mediaType);
      expect(mediaType, extension).toMatch(TEXT_MEDIA_TYPE);
    }
  });

  it("lists only types a chat attachment can be uploaded with", () => {
    const binaryTypes = CHAT_ATTACHMENT_MEDIA_TYPES.filter(
      (mediaType) => !mediaType.startsWith("text/")
    );

    for (const declaredMediaType of binaryTypes) {
      expect(
        resolveUploadMediaType({
          purpose: "chat_attachment",
          filename: "file",
          declaredMediaType,
        })
      ).toBe(declaredMediaType);
    }
  });
});

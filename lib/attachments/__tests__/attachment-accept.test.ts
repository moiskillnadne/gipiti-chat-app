import { describe, expect, it } from "vitest";

import {
  ALL_ATTACH_ACCEPT,
  acceptFor,
  buildAllAttachAccept,
  CAMERA_ACCEPT,
  PHOTO_ACCEPT,
} from "@/lib/attachments/attachment-accept";

const PDF = "application/pdf";

describe("attachment accept lists", () => {
  it("offers PDF documents to a model that reads them", () => {
    expect(acceptFor("document", true)).toContain(PDF);
    expect(ALL_ATTACH_ACCEPT).toContain(PDF);
  });

  it("drops PDF, and nothing else, for a model that rejects it", () => {
    // Act
    const accept = buildAllAttachAccept(false);

    // Assert
    expect(accept).not.toContain(PDF);
    expect(accept.split(",")).toEqual(
      ALL_ATTACH_ACCEPT.split(",").filter((token) => token !== PDF)
    );
  });

  it("asks the camera for any image, which Android needs with capture", () => {
    expect(CAMERA_ACCEPT).toBe("image/*");
  });

  it("asks the camera and the photo library for images only", () => {
    const tokens = `${CAMERA_ACCEPT},${PHOTO_ACCEPT}`.split(",");

    expect(tokens.every((token) => token.startsWith("image/"))).toBe(true);
  });
});

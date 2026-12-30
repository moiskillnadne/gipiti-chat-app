import { describe, expect, it } from "vitest";

import type { Attachment } from "@/lib/types";
import { getPhotoLimitNotice } from "../photo-limit-notice";

const buildAttachments = (
  count: number,
  contentType = "image/png"
): Attachment[] =>
  Array.from({ length: count }, (_value, position) => ({
    url: `https://blob.test/${contentType}-${position}`,
    name: `file-${position}`,
    contentType,
  }));

describe("getPhotoLimitNotice", () => {
  it.each([
    ["nano-banana-3", 5, { key: "firstOnly", values: { count: 4 } }],
    ["flux-kontext-max", 2, { key: "lastOnly" }],
    ["recraft-v4.1-pro", 1, { key: "textOnly" }],
    ["recraft-v4.1-flash", 1, { key: "textOnly" }],
  ])("tells what %s will take of %i photos", (modelId, count, expected) => {
    expect(getPhotoLimitNotice(modelId, buildAttachments(count))).toEqual(
      expected
    );
  });

  it.each([
    ["nano-banana-3", 4],
    ["flux-kontext-max", 1],
    ["recraft-v4.1-pro", 0],
  ])("says nothing when %s takes all %i photos", (modelId, count) => {
    expect(getPhotoLimitNotice(modelId, buildAttachments(count))).toBeNull();
  });

  it("counts photos only", () => {
    const attachments = [
      ...buildAttachments(1),
      ...buildAttachments(3, "application/pdf"),
    ];

    expect(getPhotoLimitNotice("flux-kontext-max", attachments)).toBeNull();
  });

  it.each(["sonnet-5.5", "veo-3.1"])(
    "says nothing for %s, which is not an image model",
    (modelId) => {
      expect(getPhotoLimitNotice(modelId, buildAttachments(9))).toBeNull();
    }
  );
});
